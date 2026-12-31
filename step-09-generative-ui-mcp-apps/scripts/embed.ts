// Loads both companies' policies and embeds product descriptions: npm run embed
// Company A uses the shared database, company B the enterprise one.
import { Client } from "pg";
import { storeDocument } from "../src/policies.ts";
import { embed, model, need, readPolicies } from "./embedding-input.ts";

async function load(folder: string, orgId: string, url: string) {
	const documents = await readPolicies(folder);
	// All embedding happens before the write transaction, so no transaction waits on it.
	const embedded = [];
	for (const document of documents) {
		embedded.push({ document, vectors: await embed(document.passages.map((p) => p.content)) });
	}

	const client = new Client({ connectionString: url });
	client.on("error", (error) => console.error("Database connection error:", error.message));
	await client.connect();
	const begin = async () => {
		await client.query("BEGIN");
		await client.query("SELECT set_config('app.tenant_id', $1, true)", [orgId]);
	};
	try {
		await begin();
		const { rows: products } = await client.query<{ product_id: number; description: string }>(
			`SELECT product_id, description FROM public.products
			 WHERE org_id = $1 AND description IS NOT NULL ORDER BY product_id`,
			[orgId],
		);
		await client.query("COMMIT");
		const productVectors = products.length
			? await embed(products.map((p) => p.description))
			: [];

		await begin();
		for (const { document, vectors } of embedded) {
			await storeDocument(client, orgId, document, model, vectors);
		}
		for (const [i, product] of products.entries()) {
			await client.query(
				`UPDATE public.products
				 SET description_embedding = $3::vector, description_embedding_model = $4
				 WHERE org_id = $1 AND product_id = $2`,
				[orgId, product.product_id, JSON.stringify(productVectors[i]), model],
			);
		}
		await client.query("COMMIT");
		const rules = documents.reduce((sum, d) => sum + d.passages.length, 0);
		console.log(`${folder}: ${rules} passages, ${products.length} products (${model})`);
	} catch (error) {
		await client.query("ROLLBACK").catch(() => {});
		// The code only: Postgres messages can quote row values.
		const code = (error as { code?: string }).code;
		throw new Error(`${folder} failed${code ? ` (${code})` : `: ${(error as Error).message}`}`);
	} finally {
		await client.end();
	}
}

// Check everything before changing anything.
const companies = [
	["company-a", need("COMPANY_A_ORG_ID"), need("MIGRATE_DATABASE_URL")],
	["company-b", need("COMPANY_B_ORG_ID"), need("MIGRATE_DATABASE_URL_ENTERPRISE")],
] as const;
if (companies[0][1] === companies[1][1]) throw new Error("The two company IDs must differ");
for (const [folder, orgId, url] of companies) await load(folder, orgId, url);
