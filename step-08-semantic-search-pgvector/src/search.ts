// Search by meaning. Every query runs through forTenant, so the company is set on
// the transaction, and also names org_id itself.
import type { Client } from "pg";
import { forTenant, type TenantCtx } from "./db";
import { embed } from "./embed";
import {
	CODE_SQL,
	codePattern,
	mergeProducts,
	PASSAGES_SQL,
	POLICY_THRESHOLD,
	PRODUCT_THRESHOLD,
	PRODUCTS_SQL,
} from "./search-sql";

export type Passage = {
	document_id: string;
	title: string;
	file: string;
	line: number;
	content: string;
	similarity: number;
};

export type Product = {
	product_id: number;
	name: string;
	category: string;
	unit_price: number;
	description: string;
	similarity: number;
};

// A problem the caller should hear about as it is, not as a database failure.
export class SearchError extends Error {}

// Embedded before the transaction opens, so no connection waits on the model.
async function embedOne(text: string) {
	try {
		const { model, vectors } = await embed([text]);
		return { model, vector: JSON.stringify(vectors[0]) };
	} catch (error) {
		console.error("Embedding error:", error instanceof Error ? error.message : error);
		throw new SearchError("The question could not be embedded.");
	}
}

// An empty result must not hide that the rows were embedded with another model.
async function checkModel(db: Client, sql: string, orgId: string, model: string) {
	const { rows } = await db.query<{ other: boolean }>(sql, [orgId, model]);
	if (rows[0]?.other) {
		throw new SearchError(`Embeddings were not made with ${model}. Run npm run embed.`);
	}
}

export async function searchPolicy(ctx: TenantCtx, question: string) {
	const { model, vector } = await embedOne(question);
	const rows = await forTenant(ctx, async (db) => {
		const result = await db.query<Passage>(PASSAGES_SQL, [ctx.orgId, vector, model]);
		if (!result.rows.length) {
			await checkModel(
				db,
				`SELECT EXISTS (SELECT 1 FROM public.policy_passages
				 WHERE org_id = $1 AND embedding_model <> $2) AS other`,
				ctx.orgId,
				model,
			);
		}
		return result.rows;
	});

	const passages = rows.filter((row) => row.similarity >= POLICY_THRESHOLD[model]!);
	return {
		passages,
		abstained: !passages.length,
		message: passages.length
			? "Answer only from these passages and cite document and line for each rule used. If they do not answer the question, say the policies do not cover it."
			: "No policy passage is close enough. Say that the company's policies do not cover this question. Do not answer it from general knowledge.",
	};
}

export async function findProducts(ctx: TenantCtx, query: string, limit: number) {
	const { model, vector } = await embedOne(query);
	const rows = await forTenant(ctx, async (db) => {
		const result = await db.query<Product>(PRODUCTS_SQL, [ctx.orgId, vector, model, limit]);
		if (!result.rows.length) {
			await checkModel(
				db,
				`SELECT EXISTS (SELECT 1 FROM public.products
				 WHERE org_id = $1 AND description_embedding_model <> $2) AS other`,
				ctx.orgId,
				model,
			);
		}
		return result.rows;
	});

	const pattern = codePattern(query);
	const coded = pattern
		? await forTenant(ctx, async (db) => {
				const values = [ctx.orgId, vector, model, limit, pattern];
				return (await db.query<Product>(CODE_SQL, values)).rows;
			})
		: [];
	const products = mergeProducts(coded, rows, PRODUCT_THRESHOLD[model]!, limit);
	return {
		products,
		abstained: !products.length,
		message: products.length
			? "Name the products you use. Suggest only products listed here."
			: "No product description is close enough. Say that no matching product was found.",
	};
}
