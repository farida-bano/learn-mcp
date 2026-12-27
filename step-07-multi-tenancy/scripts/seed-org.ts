// Copies the demo company's sales into your company: npm run seed -- <org-id>
import { Client } from "pg";
import { copyDemo } from "./copy-demo.ts";

const orgId = process.argv[2];
const url = process.env.MIGRATE_DATABASE_URL;
if (!orgId || orgId === "demo") throw new Error("Usage: npm run seed -- <your-company-id>");
if (!url) throw new Error("Set MIGRATE_DATABASE_URL in .env.migrate");

const client = new Client({ connectionString: url });
client.on("error", (error) => console.error("Database connection error:", error.message));
await client.connect();
try {
	await client.query("BEGIN");
	// One seed at a time, so two runs cannot both find the company empty.
	await client.query("SELECT pg_advisory_xact_lock(hashtext('learn-mcp-seed'))");
	await client.query("SELECT set_config('app.tenant_id', $1, true)", [orgId]);
	const existing = await client.query("SELECT 1 FROM public.customers WHERE org_id = $1 LIMIT 1", [
		orgId,
	]);
	if (existing.rowCount) {
		console.log("This company already has data. Nothing was changed.");
	} else {
		await copyDemo(client, orgId);
		console.log("Demo sales copied.");
	}
	await client.query("COMMIT");
} catch (error) {
	await client.query("ROLLBACK");
	// The code only: Postgres messages can quote row values.
	throw new Error(`Seed failed (${(error as { code?: string }).code})`);
} finally {
	await client.end();
}
