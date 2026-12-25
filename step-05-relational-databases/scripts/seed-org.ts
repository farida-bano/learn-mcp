// Copies the demo company's sales into your company: npm run seed -- <org-id>
import { Client } from "pg";

const orgId = process.argv[2];
const url = process.env.MIGRATE_DATABASE_URL;
if (!orgId || orgId === "demo") throw new Error("Usage: npm run seed -- <your-company-id>");
if (!url) throw new Error("Set MIGRATE_DATABASE_URL in .env.migrate");

// Parents first, so every foreign key already has its row.
const tables = {
	"staging.flat_sales":
		"order_id, order_date, customer_name, customer_email, customer_city, product_name, category, unit_price, quantity",
	"public.customers": "customer_id, name, email, city",
	"public.categories": "category_id, name",
	"public.products": "product_id, category_id, name, unit_price",
	"public.orders": "order_id, order_date, customer_id",
	"public.order_items": "order_id, line_no, product_id, unit_price, quantity",
};

const client = new Client({ connectionString: url });
client.on("error", (error) => console.error("Database connection error:", error.message));
await client.connect();
try {
	await client.query("BEGIN");
	// One seed at a time, so two runs cannot both find the company empty.
	await client.query("SELECT pg_advisory_xact_lock(hashtext('learn-mcp-seed'))");
	const existing = await client.query("SELECT 1 FROM public.customers WHERE org_id = $1 LIMIT 1", [
		orgId,
	]);
	if (existing.rowCount) {
		console.log("This company already has data. Nothing was changed.");
	} else {
		for (const [table, columns] of Object.entries(tables)) {
			const result = await client.query(
				`INSERT INTO ${table} (org_id, ${columns})
				 SELECT $1, ${columns} FROM ${table} WHERE org_id = 'demo'`,
				[orgId],
			);
			console.log(`${table}: ${result.rowCount} rows`);
		}
	}
	await client.query("COMMIT");
} catch (error) {
	await client.query("ROLLBACK");
	throw error;
} finally {
	await client.end();
}
