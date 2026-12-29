// Signs up and calls the server the way an MCP client does.
import { env, exports } from "cloudflare:workers";

const origin = "https://example.com";
const redirectUri = "https://client.example/callback";
let visitor = 0;

const send = (path: string, init: RequestInit = {}) => {
	const headers = new Headers(init.headers);
	// A new address each time, so sign-up rate limits do not join the tests up.
	headers.set("cf-connecting-ip", `10.0.${Math.floor(++visitor / 250)}.${visitor % 250}`);
	return exports.default.fetch(
		new Request(new URL(path, origin), { redirect: "manual", ...init, headers }),
	);
};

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
	if (!url) throw new Error(`No redirect (${response.status})`);
	return new URL(url, origin);
};

async function tokenRequest(body: Record<string, string>) {
	const response = await send("/api/auth/oauth2/token", {
		method: "POST",
		headers: { "content-type": "application/x-www-form-urlencoded" },
		body: new URLSearchParams({ ...body, resource: `${origin}/mcp` }),
	});
	return (await response.json()) as { access_token: string; refresh_token: string };
}

export async function connect(email: string) {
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
	const consented = await send("/api/auth/oauth2/consent", {
		method: "POST",
		headers: { "content-type": "application/json", origin, cookie, accept: "application/json" },
		body: JSON.stringify({ accept: true, oauth_query: step.search.slice(1) }),
	});
	const callback = await next(consented);
	const tokens = await tokenRequest({
		grant_type: "authorization_code",
		code: callback.searchParams.get("code") ?? "",
		client_id,
		redirect_uri: redirectUri,
		code_verifier: verifier,
	});
	const row = await env.DB.prepare(
		`SELECT u.id AS userId, m.organizationId AS orgId FROM "user" u
		 JOIN "member" m ON m.userId = u.id WHERE u.email = ?1`,
	)
		.bind(email)
		.first<{ userId: string; orgId: string }>();
	return {
		token: tokens.access_token,
		userId: row!.userId,
		orgId: row!.orgId,
		cookie, // the browser session, for trying the server's own pages
		refresh: async () =>
			(
				await tokenRequest({
					grant_type: "refresh_token",
					refresh_token: tokens.refresh_token,
					client_id,
				})
			).access_token,
	};
}

export function rpc(token: string, method: string, name: string, params: object) {
	return send("/mcp", {
		method: "POST",
		headers: {
			Authorization: `Bearer ${token}`,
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

type Result = {
	isError?: boolean;
	structuredContent?: Record<string, any>;
};

// A rejected call may come back as a protocol error or as an isError result.
export async function callTool(token: string, name: string, args: object = {}): Promise<Result> {
	const response = await rpc(token, "tools/call", name, { name, arguments: args });
	const body = (await response.json()) as { result?: Result; error?: unknown };
	return body.result ?? { isError: Boolean(body.error) };
}
