import { McpServer, type AuthInfo } from "@modelcontextprotocol/server";
import { oauthProviderAuthServerMetadata } from "@better-auth/oauth-provider";
import { requireMcpAuth } from "@better-auth/mcp";
import { createMcpHandler } from "agents/mcp/server";
import { createAuth } from "./auth";
import { authPage } from "./auth-pages";
import { findRole } from "./membership";
import { createNoteReader } from "./note-reader";
import type { UserScope } from "./notes";
import { registerNotesTools } from "./tools";
import { registerNoteResources } from "./resources/notes-resource";
import { registerNotePrompts } from "./prompts/note-prompts";

// Only reaches clients holding an open subscriptions/listen stream. Carries no note data.
function notesChanged() {
	mcpHandler.notify.resourcesChanged();
}

function createServer({ authInfo }: { authInfo?: AuthInfo }): McpServer {
	const scope = authInfo?.extra?.scope as UserScope | undefined;
	if (!scope) throw new Error("Unauthenticated request reached the MCP server");
	const server = new McpServer(
		{ name: "learn-mcp-step-04", version: "1.0.0" },
		{ capabilities: { resources: { listChanged: true } } },
	);
	registerNotesTools(server, scope, notesChanged);
	registerNoteResources(server, createNoteReader(scope));
	registerNotePrompts(server);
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
					const role =
						userId && typeof orgId === "string" ? await findRole(userId, orgId) : null;
					if (!userId || typeof orgId !== "string" || !role) {
						return new Response("403 Forbidden: you are not a member of this company", {
							status: 403,
						});
					}
					return mcpHandler.fetch(verified, {
						authInfo: {
							token: "",
							clientId: typeof claims.azp === "string" ? claims.azp : "",
							scopes: [],
							extra: { scope: { userId, orgId, role } satisfies UserScope },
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
