import { applyD1Migrations } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { Client } from "pg";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import { copyDemo } from "../scripts/copy-demo.ts";
import { can } from "../src/tenant";
import { tenantEnvelope, tenantKey, tenantObjectName } from "../src/tenant-keys";
import { callTool, connect, rpc } from "./client";

beforeAll(async () => {
	const { TEST_MIGRATIONS } = env as unknown as {
		TEST_MIGRATIONS: Parameters<typeof applyD1Migrations>[1];
	};
	await applyD1Migrations(env.DB, TEST_MIGRATIONS);
});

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

const seed = (url: string, orgId: string) =>
	withDb(url, async (db) => {
		await db.query("BEGIN");
		await copyDemo(db, orgId);
		await db.query("COMMIT");
	});

const orderCount = (url: string, orgId: string) =>
	withDb(url, async (db) => {
		const { rows } = await db.query(
			"SELECT count(*)::int AS n FROM public.orders WHERE org_id = $1",
			[orgId],
		);
		return rows[0].n as number;
	});

const setRole = (userId: string, role: string) =>
	env.DB.prepare(`UPDATE "member" SET role = ?2 WHERE userId = ?1`).bind(userId, role).run();

const setTier = (orgId: string, binding: string) =>
	env.DB.prepare(
		`INSERT INTO "tenants" (org_id, tier, database_binding) VALUES (?1, 'enterprise', ?2)`,
	)
		.bind(orgId, binding)
		.run();

describe("tenant helpers", () => {
	const a = { orgId: "a", userId: "u", requestId: "r", role: "admin" };

	it("builds keys that cannot collide across companies", () => {
		expect(tenantKey(a, "settings")).toBe("org:a:settings");
		expect(tenantKey({ orgId: "a:b" }, "c")).not.toBe(tenantKey({ orgId: "a" }, "b", "c"));
		expect(tenantObjectName(a)).toBe("org:a");
		expect(() => tenantKey(a, "")).toThrow();
		expect(() => tenantKey({ orgId: "" })).toThrow();
	});
	it("sends only the three envelope fields", () => {
		expect(tenantEnvelope(a)).toEqual({ orgId: "a", userId: "u", requestId: "r" });
	});
	it("gives each role its permissions", () => {
		expect(can({ role: "admin" }, "members:list")).toBe(true);
		expect(can({ role: "member" }, "orders:write")).toBe(true);
		expect(can({ role: "member" }, "members:list")).toBe(false);
		expect(can({ role: "viewer" }, "orders:write")).toBe(false);
		expect(can({ role: "viewer" }, "data:read")).toBe(true);
	});
});

describe("access ends on the next call", () => {
	it("refuses a removed member's token", async () => {
		const user = await connect("removed@example.com");
		expect((await callTool(user.token, "describe_schema")).isError).toBeFalsy();
		await env.DB.prepare(`DELETE FROM "member" WHERE userId = ?1`).bind(user.userId).run();
		expect((await rpc(user.token, "tools/list", "", {})).status).toBe(403);
	});

	it("refuses a demoted admin, and a role that may not write", async () => {
		const user = await connect("demoted@example.com");
		expect((await callTool(user.token, "list_company_members")).isError).toBeFalsy();
		await setRole(user.userId, "member");
		const refused = await callTool(user.token, "list_company_members");
		expect(refused.structuredContent?.error?.code).toBe("FORBIDDEN");
		await setRole(user.userId, "viewer");
		const order = await callTool(user.token, "create_order", {
			customer_email: "bilal@example.com",
			items: [{ product: "Stapler", quantity: 1 }],
		});
		expect(order.structuredContent?.error?.code).toBe("FORBIDDEN");
	});
});

describe("the company comes only from the token", () => {
	it("no tool accepts a company or user id", async () => {
		const user = await connect("schema@example.com");
		const response = await rpc(user.token, "tools/list", "", {});
		const { result } = (await response.json()) as {
			result: { tools: { name: string; inputSchema: Record<string, any> }[] };
		};
		expect(result.tools).toHaveLength(14);
		for (const tool of result.tools) {
			for (const field of Object.keys(tool.inputSchema.properties ?? {})) {
				expect(field, tool.name).not.toMatch(/^(org|user)_?id$/i);
			}
			expect(tool.inputSchema.additionalProperties, tool.name).toBe(false);
		}
	});

	it("rejects an argument that names another company", async () => {
		const mine = await connect("mine@example.com");
		const other = await connect("other@example.com");
		for (const name of ["describe_schema", "list_orders", "list_company_members"]) {
			expect((await callTool(mine.token, name, { org_id: other.orgId })).isError, name).toBe(true);
		}
	});

	it("keeps one company for a token's whole life", async () => {
		const guest = await connect("guest@example.com");
		const host = await connect("host@example.com");
		await env.DB.prepare(
			`INSERT INTO "member" (id, organizationId, userId, role, createdAt)
			 VALUES (?1, ?2, ?3, 'admin', ?4)`,
		)
			.bind(crypto.randomUUID(), host.orgId, guest.userId, new Date().toISOString())
			.run();
		for (const token of [guest.token, await guest.refresh()]) {
			const list = await callTool(token, "list_company_members");
			expect(list.structuredContent?.members).toHaveLength(1);
		}
	});
});

describe("tenant router", () => {
	it("keeps an enterprise company in its own database", async () => {
		const big = await connect("enterprise@example.com");
		await setTier(big.orgId, "HYPERDRIVE_ENTERPRISE");
		await seed(env.DATABASE_URL_ENTERPRISE, big.orgId);

		const page = await callTool(big.token, "list_orders");
		expect(page.structuredContent?.orders).toHaveLength(20);
		const order = await callTool(big.token, "create_order", {
			customer_email: "bilal@example.com",
			items: [{ product: "Stapler", quantity: 1 }],
		});
		expect(order.isError).toBeFalsy();
		expect(await orderCount(env.DATABASE_URL_ENTERPRISE, big.orgId)).toBe(155);
		expect(await orderCount(env.DATABASE_URL, big.orgId)).toBe(0);
	});

	it("fails closed when the enterprise database is missing", async () => {
		const lost = await connect("missing@example.com");
		await setTier(lost.orgId, "HYPERDRIVE_MISSING");
		await seed(env.DATABASE_URL, lost.orgId); // must not be read
		expect((await callTool(lost.token, "list_orders")).isError).toBe(true);
	});
});
