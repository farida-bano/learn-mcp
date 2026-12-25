import { applyD1Migrations } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { beforeAll, expect, it } from "vite-plus/test";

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
		note?: { id: string; title: string };
		notes?: unknown[];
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

it("keeps each user's notes private and guards the admin tool", async () => {
	const alice = await connect("alice@example.com");
	const bob = await connect("bob@example.com");

	const created = await callTool(alice.token, "create_note", { title: "Secret", content: "A" });
	const id = created.structuredContent?.note?.id ?? "";
	expect(id).not.toBe("");

	const stolen = await callTool(bob.token, "get_note", { note_id: id });
	expect(stolen.structuredContent?.error?.code).toBe("NOTE_NOT_FOUND");
	expect((await callTool(bob.token, "list_notes")).structuredContent?.notes).toEqual([]);
	const resource = await rpc(bob.token, "resources/read", `note://${id}`, { uri: `note://${id}` });
	expect(await resource.text()).not.toContain("Secret");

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
