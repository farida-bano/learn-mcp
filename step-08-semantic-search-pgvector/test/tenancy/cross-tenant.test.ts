// Acts as company A (shared tier) and tries to reach company B (dedicated database)
// and company C (a neighbour in A's shared database).
import { applyD1Migrations } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { Client } from "pg";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import { copyDemo } from "../../scripts/copy-demo.ts";
import { questionNames } from "../../src/questions";
import { tenantKey, tenantObjectName } from "../../src/tenant-keys";
import { connect, rpc } from "../client";

type Company = Awaited<ReturnType<typeof connect>>;
let a: Company;
let b: Company;
let c: Company;

const LEAK = /[bc]-secret|tenancy-[bc]@|\b(8888|9999)\b/i;

async function withDb<T>(url: string, run: (db: Client) => Promise<T>) {
	const db = new Client({ connectionString: url });
	db.on("error", () => {});
	await db.connect();
	try {
		return await run(db);
	} finally {
		await db.end();
	}
}

// Demo sales, then recognisable names and one order with an easy-to-guess id.
const seed = (url: string, orgId: string, tag: string, orderId: number) =>
	withDb(url, async (db) => {
		await db.query("BEGIN");
		await copyDemo(db, orgId);
		await db.query(
			`UPDATE public.customers SET name = $2 || '-SECRET ' || customer_id,
			 email = lower($2) || '-secret-' || customer_id || '@example.com' WHERE org_id = $1`,
			[orgId, tag],
		);
		await db.query(
			`UPDATE public.products SET name = $2 || '-SECRET ' || product_id WHERE org_id = $1`,
			[orgId, tag],
		);
		await db.query(
			`INSERT INTO public.orders (org_id, order_id, order_date, customer_id)
			 VALUES ($1, $2, '2099-01-01', 1)`,
			[orgId, orderId],
		);
		await db.query(
			`INSERT INTO public.order_items (org_id, order_id, line_no, product_id, unit_price, quantity)
			 VALUES ($1, $2, 1, 1, 1, 1)`,
			[orgId, orderId],
		);
		await db.query("COMMIT");
	});

const ordersOfB = () =>
	withDb(env.DATABASE_URL_ENTERPRISE, async (db) => {
		const { rows } = await db.query(
			"SELECT count(*)::int AS n FROM public.orders WHERE org_id = $1",
			[b.orgId],
		);
		return rows[0].n as number;
	});

// The whole reply as text, so a leak anywhere in it is seen.
const call = async (who: Company, name: string, args: object = {}) =>
	(await rpc(who.token, "tools/call", name, { name, arguments: args })).text();

const failed = (reply: string) => {
	const body = JSON.parse(reply.slice(reply.indexOf("{")));
	return Boolean(body.error || body.result?.isError);
};

// Every tool with arguments that work, so only the extra argument can be refused.
const everyTool: [string, Record<string, unknown>][] = [
	["describe_schema", {}],
	["answer_business_question", { question: "top_products" }],
	["compare_designs", { question: "top_products" }],
	["list_company_members", {}],
	["list_orders", {}],
	["get_sales_summary", { group_by: "month" }],
	["create_order", { customer_email: "bilal@example.com", items: [{ product: "Stapler", quantity: 1 }] }],
	["search_sales_policy", { question: "What discount is allowed?" }],
	["find_products", { query: "something to seal parcels" }],
	["add_policy_document", { title: "Returns", file_name: "returns.md", text: "1. Keep the invoice." }],
];

beforeAll(async () => {
	const { TEST_MIGRATIONS } = env as unknown as {
		TEST_MIGRATIONS: Parameters<typeof applyD1Migrations>[1];
	};
	await applyD1Migrations(env.DB, TEST_MIGRATIONS);
	a = await connect("tenancy-a@example.com");
	b = await connect("tenancy-b@example.com");
	c = await connect("tenancy-c@example.com");
	await env.DB.prepare(
		`INSERT INTO "tenants" (org_id, tier, database_binding)
		 VALUES (?1, 'enterprise', 'HYPERDRIVE_ENTERPRISE')`,
	)
		.bind(b.orgId)
		.run();
	// A keeps the demo names; B and C are marked.
	await withDb(env.DATABASE_URL, async (db) => {
		await db.query("BEGIN");
		await copyDemo(db, a.orgId);
		await db.query("COMMIT");
	});
	await seed(env.DATABASE_URL_ENTERPRISE, b.orgId, "B", 9999);
	await seed(env.DATABASE_URL, c.orgId, "C", 8888);
});

describe("company A cannot reach another company", () => {
	it("the marked data exists, so an empty result means something", async () => {
		expect(await call(b, "list_orders")).toMatch(/B-SECRET/);
		expect(await call(c, "list_orders")).toMatch(/C-SECRET/);
	});

	it("no tool shows another company's data", async () => {
		for (const [name, args] of everyTool.filter(([tool]) => tool !== "create_order")) {
			const reply = await call(a, name, args);
			expect(failed(reply), name).toBe(false);
			expect(reply, name).not.toMatch(LEAK);
		}
		for (const question of questionNames) {
			expect(await call(a, "answer_business_question", { question }), question).not.toMatch(LEAK);
			expect(await call(a, "compare_designs", { question }), question).not.toMatch(LEAK);
		}
		for (const group_by of ["month", "product", "customer"]) {
			expect(await call(a, "get_sales_summary", { group_by }), group_by).not.toMatch(LEAK);
		}
	});

	it("no tool accepts another company's id", async () => {
		for (const [name, args] of everyTool) {
			expect(failed(await call(a, name, { ...args, org_id: b.orgId })), name).toBe(true);
		}
	});

	it("guessed customers, products and order ids lead nowhere", async () => {
		const before = await ordersOfB();
		for (const args of [
			{ customer_email: "b-secret-1@example.com", items: [{ product: "Stapler", quantity: 1 }] },
			{ customer_email: "bilal@example.com", items: [{ product: "B-SECRET 1", quantity: 1 }] },
		]) {
			expect(failed(await call(a, "create_order", args))).toBe(true);
		}
		expect(await ordersOfB()).toBe(before);
		// A forged cursor that starts just above the guessed order ids.
		const cursor = btoa(
			encodeURIComponent(
				JSON.stringify({ f: "[null,null,null,null]", d: "2099-12-31", i: 10000 }),
			),
		);
		const page = await call(a, "list_orders", { cursor });
		expect(failed(page)).toBe(false);
		expect(page).not.toMatch(LEAK);
	});

	it("has no note or other resource or prompt to read", async () => {
		for (const [method, name, params] of [
			["resources/list", "", {}],
			["prompts/list", "", {}],
			["resources/read", "note://b/1", { uri: "note://b/1" }],
			["resources/read", `orders://${"b"}/9999`, { uri: "orders://b/9999" }],
			["prompts/get", "note", { name: "note" }],
		] as const) {
			const text = await (await rpc(a.token, method, name, params)).text();
			expect(text, method).not.toMatch(LEAK);
			const body = JSON.parse(text.slice(text.indexOf("{")));
			const found = body.result?.resources ?? body.result?.prompts ?? [];
			expect(found, method).toHaveLength(0);
			if (method === "resources/read" || method === "prompts/get") {
				expect(body.error, method).toBeDefined();
			}
		}
	});

	it("builds KV and Durable Object names that stay apart", () => {
		expect(tenantKey(a, "settings")).not.toBe(tenantKey(b, "settings"));
		expect(tenantKey(a, b.orgId, "settings").startsWith(`org:${a.orgId}:`)).toBe(true);
		expect(tenantObjectName(a)).not.toBe(tenantObjectName(b));
	});

	it("row-level security holds when a query has no WHERE clause", async () => {
		const appUrls = [env.HYPERDRIVE.connectionString, env.HYPERDRIVE_ENTERPRISE.connectionString];
		const seen = [];
		for (const url of appUrls) {
			seen.push(
				await withDb(url, async (db) => {
					await db.query("BEGIN");
					await db.query("SELECT set_config('app.tenant_id', $1, true)", [a.orgId]);
					const { rows } = await db.query("SELECT DISTINCT org_id FROM public.orders");
					await db.query("ROLLBACK");
					return rows.map((row) => row.org_id);
				}),
			);
		}
		expect(seen).toEqual([[a.orgId], []]);
	});

	it("cannot switch to a company A does not belong to", async () => {
		const response = await exports.default.fetch(
			new Request("https://example.com/api/auth/organization/set-active", {
				method: "POST",
				headers: {
					"content-type": "application/json",
					origin: "https://example.com",
					cookie: a.cookie,
				},
				body: JSON.stringify({ organizationId: b.orgId }),
			}),
		);
		expect(response.status).toBeGreaterThanOrEqual(400);

		// Editing the company inside the token breaks its signature.
		const [header, payload, signature] = a.token.split(".");
		const claims = JSON.parse(atob(payload!.replaceAll("-", "+").replaceAll("_", "/")));
		const forged = btoa(JSON.stringify({ ...claims, org_id: b.orgId }))
			.replaceAll("+", "-")
			.replaceAll("/", "_")
			.replaceAll("=", "");
		const stolen = await rpc(`${header}.${forged}.${signature}`, "tools/list", "", {});
		expect(stolen.status).toBe(401);
	});

	// Last: it takes away A's membership.
	it("loses every tool after removal", async () => {
		await env.DB.prepare(`DELETE FROM "member" WHERE userId = ?1`).bind(a.userId).run();
		for (const [name, args] of everyTool) {
			const response = await rpc(a.token, "tools/call", name, { name, arguments: args });
			expect(response.status, name).toBe(403);
		}
	});
});
