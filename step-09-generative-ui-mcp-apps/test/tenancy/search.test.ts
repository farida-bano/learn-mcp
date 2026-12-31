// One company's search must never return another company's passage or product.
// Two companies share a database (a, b) and one has its own (e).
import { env } from "cloudflare:workers";
import { Client } from "pg";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import { copyDemo } from "../../scripts/copy-demo.ts";
import { TEST_MODEL, testEmbed } from "../../src/embeddings";
import { storeDocument } from "../../src/policies";
import { findProducts, searchPolicy } from "../../src/search";

// The same words for everyone but the marker, so another company's rows are the
// closest possible match if a filter is missing.
const rule = (who: string) => `Discounts for ${who}-ONLY customers need approval.`;
const product = (who: string) => `A cold box for keeping ${who}-ONLY vaccines cool. Code ZZ99.`;

const companies = {
	a: { orgId: "search-a", enterprise: false },
	b: { orgId: "search-b", enterprise: false },
	e: { orgId: "search-e", enterprise: true },
};
type Who = keyof typeof companies;
const names = Object.keys(companies) as Who[];

beforeAll(async () => {
	for (const who of names) {
		const { orgId, enterprise } = companies[who];
		const db = new Client({
			connectionString: enterprise ? env.DATABASE_URL_ENTERPRISE : env.DATABASE_URL,
		});
		db.on("error", () => {});
		await db.connect();
		try {
			await db.query("BEGIN");
			await copyDemo(db, orgId);
			await storeDocument(
				db,
				orgId,
				{
					documentId: "discounts",
					title: "Discounts",
					file: "discounts.md",
					passages: [{ line: 3, content: rule(who) }],
				},
				TEST_MODEL,
				testEmbed([rule(who)]),
			);
			await db.query(
				`UPDATE public.products SET description = $2, description_embedding = $3::vector,
				 description_embedding_model = $4 WHERE org_id = $1 AND product_id = 1`,
				[orgId, product(who), JSON.stringify(testEmbed([product(who)])[0]), TEST_MODEL],
			);
			await db.query("COMMIT");
		} finally {
			await db.end();
		}
	}
});

// The second run skips row-level security, so only the queries' own org_id
// filters keep the other companies out.
describe.each(["connector", "owner (query check)"])("search, %s", (role) => {
	const ctx = (who: Who) => {
		const { orgId, enterprise } = companies[who];
		const owner = enterprise ? env.DATABASE_URL_ENTERPRISE : env.DATABASE_URL;
		return {
			orgId,
			tier: enterprise ? ("enterprise" as const) : ("shared" as const),
			binding: enterprise ? "HYPERDRIVE_ENTERPRISE" : null,
			connectionString: role === "connector" ? undefined : owner,
		};
	};

	it.each(names)("company %s gets only its own passage and product", async (who) => {
		for (const target of names) {
			// Ask with the exact words of the target company's rule.
			const { passages } = await searchPolicy(ctx(who), rule(target));
			expect(passages.map((p) => p.content)).toEqual([rule(who)]);
			const { products } = await findProducts(ctx(who), product(target), 10);
			expect(products.map((p) => p.description)).toEqual([product(who)]);
		}
		// Every company uses the same code, so the exact match must stay inside one.
		const byCode = await findProducts(ctx(who), "ZZ99", 10);
		expect(byCode.products.map((p) => p.description)).toEqual([product(who)]);
	});

	it("abstains when nothing is close", async () => {
		const result = await searchPolicy(ctx("a"), "zebra telescope volcano");
		expect(result).toMatchObject({ abstained: true, passages: [] });
		const found = await findProducts(ctx("a"), "zebra telescope volcano", 5);
		expect(found).toMatchObject({ abstained: true, products: [] });
	});
});
