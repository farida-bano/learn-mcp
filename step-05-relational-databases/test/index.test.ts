import { applyD1Migrations } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { Client } from "pg";
import { beforeAll, expect, it } from "vite-plus/test";
import { questionNames } from "../src/questions";

const origin = "https://example.com";
const redirectUri = "https://client.example/callback";

beforeAll(async () => {
	const { TEST_MIGRATIONS } = env as unknown as {
		TEST_MIGRATIONS: Parameters<typeof applyD1Migrations>[1];
	};
	await applyD1Migrations(env.DB, TEST_MIGRATIONS);
});

const send = (path: string, init: RequestInit = {}) =>
	exports.default.fetch(new Request(new URL(path, origin), { redirect: "manual", ...init }));

const b64 = (bytes: ArrayBuffer | Uint8Array) =>
	btoa(String.fromCharCode(...new Uint8Array(bytes)))
		.replaceAll("+", "-")
		.replaceAll("/", "_")
		.replaceAll("=", "");

const next = async (response: Response) => {
	const location = response.headers.get("location");
	if (location) return new URL(location, origin);
	const body = (await response.json()) as { url?: string; redirect_uri?: string };
	const url = body.url ?? body.redirect_uri;
	if (!url) throw new Error(`No redirect (${response.status}): ${JSON.stringify(body)}`);
	return new URL(url, origin);
};

// The whole flow a client such as Claude goes through, using the DCR fallback.
async function connect(email: string) {
	const registered = await send("/api/auth/oauth2/register", {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({
			client_name: "Test client",
			redirect_uris: [redirectUri],
			token_endpoint_auth_method: "none",
		}),
	});
	const { client_id } = (await registered.json()) as { client_id: string };

	const verifier = b64(crypto.getRandomValues(new Uint8Array(32)));
	const challenge = b64(
		await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)),
	);
	const authorize = new URLSearchParams({
		response_type: "code",
		client_id,
		redirect_uri: redirectUri,
		scope: "openid offline_access",
		state: "xyz",
		code_challenge: challenge,
		code_challenge_method: "S256",
		resource: `${origin}/mcp`,
	});
	const toLogin = await next(await send(`/api/auth/oauth2/authorize?${authorize}`));
	expect(toLogin.pathname).toBe("/login");

	const signedUp = await send("/api/auth/sign-up/email", {
		method: "POST",
		headers: { "content-type": "application/json", origin, accept: "application/json" },
		body: JSON.stringify({
			email,
			password: "a-long-test-password",
			name: email,
			oauth_query: toLogin.search.slice(1),
		}),
	});
	const cookie = signedUp.headers
		.getSetCookie()
		.map((value) => value.split(";")[0])
		.join("; ");
	let step = await next(signedUp);
	if (step.pathname.endsWith("/authorize")) {
		step = await next(await send(step.pathname + step.search, { headers: { cookie } }));
	}
	expect(step.pathname).toBe("/consent");

	const consented = await send("/api/auth/oauth2/consent", {
		method: "POST",
		headers: { "content-type": "application/json", origin, cookie, accept: "application/json" },
		body: JSON.stringify({ accept: true, oauth_query: step.search.slice(1) }),
	});
	const callback = await next(consented);
	const tokens = await send("/api/auth/oauth2/token", {
		method: "POST",
		headers: { "content-type": "application/x-www-form-urlencoded" },
		body: new URLSearchParams({
			grant_type: "authorization_code",
			code: callback.searchParams.get("code") ?? "",
			client_id,
			redirect_uri: redirectUri,
			code_verifier: verifier,
			resource: `${origin}/mcp`,
		}),
	});
	const { access_token } = (await tokens.json()) as { access_token: string };
	const user = await env.DB.prepare(`SELECT id FROM "user" WHERE email = ?1`)
		.bind(email)
		.first<{ id: string }>();
	return { token: access_token, userId: user?.id ?? "" };
}

async function rpc(token: string | undefined, method: string, name: string, params: object) {
	return send("/mcp", {
		method: "POST",
		headers: {
			...(token ? { Authorization: `Bearer ${token}` } : {}),
			Accept: "application/json, text/event-stream",
			"Content-Type": "application/json",
			"MCP-Protocol-Version": "2026-07-28",
			"Mcp-Method": method,
			"Mcp-Name": name,
		},
		body: JSON.stringify({
			jsonrpc: "2.0",
			id: 1,
			method,
			params: {
				...params,
				_meta: {
					"io.modelcontextprotocol/protocolVersion": "2026-07-28",
					"io.modelcontextprotocol/clientCapabilities": {},
				},
			},
		}),
	});
}

type ToolResult = {
	isError?: boolean;
	structuredContent?: {
		tables?: { table: string; keys: string[] }[];
		rows?: Record<string, unknown>[];
		same?: boolean;
		anomalies?: { subject: string; found: string }[];
		members?: { role: string }[];
		error?: { code: string };
	};
};

async function callTool(token: string, name: string, args: object = {}) {
	const response = await rpc(token, "tools/call", name, { name, arguments: args });
	expect(response.status).toBe(200);
	return ((await response.json()) as { result: ToolResult }).result;
}

it("sends clients without a token to the discovery metadata", async () => {
	const response = await rpc(undefined, "tools/list", "", {});
	expect(response.status).toBe(401);
	const challenge = response.headers.get("www-authenticate") ?? "";
	const metadataUrl = /resource_metadata="([^"]+)"/.exec(challenge)?.[1] ?? "";
	const resource = await send(metadataUrl);
	expect(resource.status).toBe(200);
	expect(await resource.json()).toMatchObject({ resource: `${origin}/mcp` });

	const server = await send("/.well-known/oauth-authorization-server/api/auth");
	expect(server.status).toBe(200);
	expect(await server.json()).toMatchObject({
		client_id_metadata_document_supported: true,
		registration_endpoint: `${origin}/api/auth/oauth2/register`,
	});
	expect((await rpc("not-a-token", "tools/list", "", {})).status).toBe(401);
});

// Gives a company the demo sales, the way scripts/seed-org.ts does.
async function seed(orgId: string) {
	const db = new Client({ connectionString: env.DATABASE_URL });
	// Closing a socket in Workers raises an error event; without a listener it is unhandled.
	db.on("error", () => {});
	await db.connect();
	const copy = async (table: string, columns: string) =>
		db.query(
			`INSERT INTO ${table} (org_id, ${columns}) SELECT $1, ${columns} FROM ${table} WHERE org_id = 'demo'`,
			[orgId],
		);
	await copy(
		"staging.flat_sales",
		"order_id, order_date, customer_name, customer_email, customer_city, product_name, category, unit_price, quantity",
	);
	await copy("public.customers", "customer_id, name, email, city");
	await copy("public.categories", "category_id, name");
	await copy("public.products", "product_id, category_id, name, unit_price");
	await copy("public.orders", "order_id, order_date, customer_id");
	await copy("public.order_items", "order_id, line_no, product_id, unit_price, quantity");
	await db.end();
}

const companyOf = async (userId: string) =>
	(await env.DB.prepare(`SELECT organizationId AS id FROM "member" WHERE userId = ?1`)
		.bind(userId)
		.first<{ id: string }>())!.id;

it("answers only from the signed-in user's company and guards the admin tool", async () => {
	const alice = await connect("alice@example.com");
	const bob = await connect("bob@example.com");
	await seed(await companyOf(alice.userId));

	const schema = await callTool(alice.token, "describe_schema");
	expect(schema.structuredContent?.tables).toHaveLength(6);

	// Every question runs on both designs.
	for (const question of questionNames) {
		const answer = await callTool(alice.token, "answer_business_question", { question });
		expect(answer.isError, question).toBeFalsy();
		const compared = await callTool(alice.token, "compare_designs", { question });
		expect(compared.isError, question).toBeFalsy();
		// The city stored twice changes only the two questions that group by it.
		expect(compared.structuredContent?.same, question).toBe(
			question !== "revenue_by_city" && question !== "best_customers",
		);
	}

	const average = await callTool(alice.token, "answer_business_question", {
		question: "average_order_value",
	});
	// PKR 867,970 over 154 orders.
	expect(average.structuredContent?.rows).toEqual([{ average_order_value: 5636.17, orders: 154 }]);

	const compared = await callTool(alice.token, "compare_designs", { question: "revenue_by_city" });
	expect(compared.structuredContent?.anomalies).toContainEqual(
		expect.objectContaining({ subject: "ayesha@example.com", found: "Islamabad, Lahore" }),
	);

	// Bob's company has no sales, so none of Alice's may show.
	const bobs = await callTool(bob.token, "answer_business_question", { question: "top_products" });
	expect(bobs.structuredContent?.rows).toEqual([]);
	const bobCompared = await callTool(bob.token, "compare_designs", { question: "top_products" });
	expect(bobCompared.structuredContent?.anomalies).toEqual([]);

	// Alice is admin of her personal company.
	const members = await callTool(alice.token, "list_company_members");
	expect(members.structuredContent?.members).toHaveLength(1);

	// The role is read on every request, so the same token is now a member's.
	await env.DB.prepare(`UPDATE "member" SET role = 'member' WHERE userId = ?1`)
		.bind(alice.userId)
		.run();
	const refused = await callTool(alice.token, "list_company_members");
	expect(refused.isError).toBe(true);
	expect(refused.structuredContent?.error?.code).toBe("FORBIDDEN");

	// And a removed user is refused outright.
	await env.DB.prepare(`DELETE FROM "member" WHERE userId = ?1`).bind(alice.userId).run();
	expect((await rpc(alice.token, "tools/list", "", {})).status).toBe(403);
});
