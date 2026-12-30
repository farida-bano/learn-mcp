import type { Client } from "pg";

// Parents first, so every foreign key already has its row.
const tables = {
	"staging.flat_sales":
		"order_id, order_date, customer_name, customer_email, customer_city, product_name, category, unit_price, quantity",
	"public.customers": "customer_id, name, email, city",
	"public.categories": "category_id, name",
	"public.products": "product_id, category_id, name, unit_price, description",
	"public.orders": "order_id, order_date, customer_id",
	"public.order_items": "order_id, line_no, product_id, unit_price, quantity",
};

const asCompany = (client: Client, orgId: string) =>
	client.query("SELECT set_config('app.tenant_id', $1, true)", [orgId]);

// Call inside a transaction. Row-level security shows one company at a time,
// so each table is read as 'demo' and written as the new company.
export async function copyDemo(client: Client, orgId: string) {
	for (const [table, columns] of Object.entries(tables)) {
		await asCompany(client, "demo");
		const demo = await client.query(
			`SELECT coalesce(json_agg(t), '[]')::text AS rows FROM ${table} t WHERE org_id = 'demo'`,
		);
		await asCompany(client, orgId);
		await client.query(
			`INSERT INTO ${table} (org_id, ${columns})
			 SELECT $1, ${columns} FROM json_populate_recordset(NULL::${table}, $2::json)`,
			[orgId, demo.rows[0].rows],
		);
	}
}
