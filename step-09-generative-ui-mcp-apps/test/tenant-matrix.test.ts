// The data matrix (acts as company A against every table and tool) and the query check.
import { env } from "cloudflare:workers";
import { Client } from "pg";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import { copyDemo } from "../scripts/copy-demo.ts";
import { TEST_MODEL, testEmbed } from "../src/embeddings";
import { storeDocument } from "../src/policies";
import { questionNames } from "../src/questions";
import { runQuestion } from "../src/tools/answer-business-question";
import { runCompare } from "../src/tools/compare-designs";
import { createOrder } from "../src/tools/create-order";
import { salesSummary } from "../src/tools/get-sales-summary";
import { listOrders, listOrdersInput } from "../src/tools/list-orders";

const A = "matrix-a";
const B = "matrix-b";
const TABLES = [
	"public.categories",
	"public.company_settings",
	"public.customers",
	"public.order_items",
	"public.orders",
	"public.policy_documents",
	"public.policy_passages",
	"public.products",
	"staging.flat_sales",
];

async function connect(connectionString: string) {
	const db = new Client({ connectionString });
	db.on("error", () => {});
	await db.connect();
	return db;
}

const asOwner = async (sql: string) => {
	const db = await connect(env.DATABASE_URL);
	try {
		return (await db.query(sql)).rows;
	} finally {
		await db.end();
	}
};

// Runs one statement as the Worker's role for company A, then always rolls back.
async function asA(sql: string, setCompany = true) {
	const db = await connect(env.HYPERDRIVE.connectionString);
	try {
		await db.query("BEGIN");
		if (setCompany) await db.query("SELECT set_config('app.tenant_id', $1, true)", [A]);
		return await db.query(sql);
	} finally {
		await db.query("ROLLBACK").catch(() => {});
		await db.end();
	}
}

beforeAll(async () => {
	const db = await connect(env.DATABASE_URL);
	await db.query("BEGIN");
	await copyDemo(db, A);
	await copyDemo(db, B);
	for (const orgId of [A, B]) {
		await storeDocument(
			db,
			orgId,
			{
				documentId: "returns",
				title: "Returns",
				file: "returns.md",
				passages: [{ line: 3, content: "Returns need an invoice." }],
			},
			TEST_MODEL,
			testEmbed(["Returns need an invoice."]),
		);
	}
	await db.query(`INSERT INTO public.company_settings (org_id) VALUES ('${A}'), ('${B}')`);
	// Make B's rows recognisable and the newest, so a leak lands on the first page.
	await db.query(`UPDATE public.customers SET name = 'B-ONLY ' || customer_id,
		email = 'b-only-' || customer_id || '@example.com' WHERE org_id = '${B}'`);
	await db.query(`UPDATE public.products SET name = 'B-ONLY ' || product_id WHERE org_id = '${B}'`);
	await db.query(`UPDATE public.orders SET order_date = '2099-01-01' WHERE org_id = '${B}'`);
	await db.query("COMMIT");
	await db.end();
});

it("the connector role cannot bypass row-level security", async () => {
	const { rows } = await asA(
		"SELECT current_user AS me, rolbypassrls FROM pg_roles WHERE rolname = current_user",
	);
	expect(rows).toEqual([{ me: "stockroom_app", rolbypassrls: false }]);
});

describe.each(TABLES)("%s as company A", (table) => {
	it("shows only A, and nothing with no company", async () => {
		expect((await asA(`SELECT DISTINCT org_id FROM ${table}`)).rows).toEqual([{ org_id: A }]);
		expect((await asA(`SELECT 1 FROM ${table}`, false)).rowCount).toBe(0);
	});
	it("cannot change or delete B's rows", async () => {
		expect((await asA(`UPDATE ${table} SET org_id = org_id WHERE org_id = '${B}'`)).rowCount).toBe(0);
		expect((await asA(`DELETE FROM ${table} WHERE org_id = '${B}'`)).rowCount).toBe(0);
	});
	// The message matters: a key violation here would mean the policy let the row through.
	it("cannot write a row for B", async () => {
		await expect(
			asA(`INSERT INTO ${table}
				SELECT (jsonb_populate_record(r, '{"org_id":"${B}"}')).* FROM ${table} r LIMIT 1`),
		).rejects.toThrow(/row-level security/);
		await expect(asA(`UPDATE ${table} SET org_id = '${B}'`)).rejects.toThrow(/row-level security/);
	});
});

// Run twice. The second run is the query check: row-level security is skipped,
// so only the queries' own org_id filters keep B out.
describe.each(["connector", "owner (query check)"])("tools as company A, %s", (who) => {
	const ctx = () => ({
		orgId: A,
		connectionString: who === "connector" ? undefined : env.DATABASE_URL,
	});
	const noB = (value: unknown) => expect(JSON.stringify(value)).not.toMatch(/b-only|2099/i);

	it("list_orders shows A's orders only", async () => {
		const page = await listOrders(ctx(), listOrdersInput.parse({}));
		if ("error" in page) throw new Error(page.error);
		expect(page.orders).toHaveLength(20);
		noB(page.orders);
	});
	it.each(["month", "product", "customer"] as const)("sales summary by %s", async (group_by) => {
		const summary = await salesSummary(ctx(), { group_by });
		expect(summary.groups.length).toBeGreaterThan(0);
		noB(summary);
	});
	it.each(questionNames)("question %s", async (question) => {
		const rows = await runQuestion(ctx(), question);
		// The only question that may rightly find nothing.
		if (question !== "inactive_customers") expect(rows.length).toBeGreaterThan(0);
		noB(rows);
		noB(await runCompare(ctx(), question));
	});
	it("B's customers and products look like missing ones", async () => {
		const list = (filter: object) => listOrders(ctx(), listOrdersInput.parse(filter));
		expect(await list({ customer_email: "b-only-1@example.com" })).toEqual(
			await list({ customer_email: "nobody@example.com" }),
		);
		expect(await list({ product: "B-ONLY 1" })).toEqual(await list({ product: "Nothing" }));

		const create = async (customer_email: string, product: string) => {
			const result = await createOrder(ctx(), {
				customer_email,
				items: [{ product, quantity: 1 }],
			});
			expect("isError" in result).toBe(true);
			return JSON.stringify(result).replaceAll(customer_email, "C").replaceAll(product, "P");
		};
		expect(await create("b-only-1@example.com", "Stapler")).toBe(
			await create("nobody@example.com", "Stapler"),
		);
		const foreign = await create("bilal@example.com", "B-ONLY 1");
		expect(foreign).toContain("Product not found"); // so A's customer was visible
		expect(foreign).toBe(await create("bilal@example.com", "Nothing"));
	});
});

describe("ways around row-level security", () => {
	const userSchema = "n.nspname NOT IN ('pg_catalog', 'information_schema')";

	it("every table is in the matrix, has org_id, and forces RLS", async () => {
		const rows = await asOwner(`SELECT n.nspname || '.' || c.relname AS name,
				c.relrowsecurity AND c.relforcerowsecurity AS forced
			FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
			WHERE ${userSchema} AND c.relkind IN ('r', 'p') AND c.relname <> 'schema_migrations'
			ORDER BY 1`);
		expect(rows).toEqual(TABLES.map((name) => ({ name, forced: true })));
	});
	it("no reachable SECURITY DEFINER function", async () => {
		expect(
			await asOwner(`SELECT p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
				WHERE ${userSchema} AND p.prosecdef
					AND has_schema_privilege('stockroom_app', n.oid, 'USAGE')
					AND has_function_privilege('stockroom_app', p.oid, 'EXECUTE')`),
		).toEqual([]);
	});
	it("no reachable definer view or materialized view", async () => {
		expect(
			await asOwner(`SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
				WHERE ${userSchema} AND has_schema_privilege('stockroom_app', n.oid, 'USAGE')
					AND has_any_column_privilege('stockroom_app', c.oid, 'SELECT, INSERT, UPDATE')
					AND (c.relkind = 'm' OR (c.relkind = 'v'
						AND coalesce(c.reloptions::text, '') !~* 'security_invoker=(true|on|1)'))`),
		).toEqual([]);
	});
	it("neither role holds TRUNCATE", async () => {
		// Read from the grants: a superuser owner passes has_table_privilege regardless.
		expect(
			await asOwner(`SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
				CROSS JOIN LATERAL aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
				WHERE ${userSchema} AND c.relkind IN ('r', 'p') AND c.relname <> 'schema_migrations'
					AND a.privilege_type = 'TRUNCATE'
					AND a.grantee IN (0, c.relowner, 'stockroom_app'::regrole)`),
		).toEqual([]);
	});
});
