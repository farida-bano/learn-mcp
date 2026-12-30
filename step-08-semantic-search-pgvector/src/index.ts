import { McpServer, type AuthInfo } from "@modelcontextprotocol/server";
import { oauthProviderAuthServerMetadata } from "@better-auth/oauth-provider";
import { requireMcpAuth } from "@better-auth/mcp";
import { createMcpHandler } from "agents/mcp/server";
import { createAuth } from "./auth";
import { authPage } from "./auth-pages";
import { resolveTenant } from "./tenant";
import type { UserScope } from "./scope";
import { registerTools } from "./tools";

function createServer({ authInfo }: { authInfo?: AuthInfo }): McpServer {
	const scope = authInfo?.extra?.scope as UserScope | undefined;
	if (!scope) throw new Error("Unauthenticated request reached the MCP server");
	const origin = authInfo!.extra!.origin as string;
	const server = new McpServer({ name: "learn-mcp-step-08", version: "1.0.0" });
	registerTools(server, scope, origin);
	return server;
}

// The handler is stateless: createServer runs for every MCP request.
const mcpHandler = createMcpHandler(createServer);

export default {
	async fetch(request): Promise<Response> {
		const url = new URL(request.url);
		const { pathname, origin } = url;
		const auth = createAuth(origin);

		if (pathname === "/mcp") {
			// Browsers send Origin; refuse pages from other sites.
			const from = request.headers.get("origin");
			if (from && from !== origin && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(from)) {
				return new Response("Forbidden origin", { status: 403 });
			}
			// Checks signature, issuer, expiry and audience. Without a valid token it
			// returns 401 with WWW-Authenticate pointing at the discovery metadata.
			return requireMcpAuth(
				auth,
				async (verified, claims) => {
					const { sub: userId, org_id: orgId } = claims;
					const context =
						userId && typeof orgId === "string" ? await resolveTenant(userId, orgId) : null;
					if (!context) {
						return new Response("403 Forbidden: you are not a member of this company", {
							status: 403,
						});
					}
					return mcpHandler.fetch(verified, {
						authInfo: {
							token: "",
							clientId: typeof claims.azp === "string" ? claims.azp : "",
							scopes: [],
							extra: { scope: context satisfies UserScope, origin },
						},
					});
				},
				{ resource: `${origin}/mcp` },
			)(request);
		}
		if (pathname.startsWith("/.well-known/oauth-authorization-server")) {
			return oauthProviderAuthServerMetadata(auth)(request);
		}
		if (pathname.startsWith("/api/auth") || pathname.startsWith("/.well-known/")) {
			return auth.handler(request);
		}
		return authPage(pathname) ?? new Response("Not Found", { status: 404 });
	},
} satisfies ExportedHandler<Env>;
