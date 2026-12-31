import { cimd } from "@better-auth/cimd";
import { mcp } from "@better-auth/mcp";
import type { BetterAuthOptions } from "better-auth";
import { jwt, organization } from "better-auth/plugins";
import { fetchClientMetadataResource } from "./client-metadata";

// Shared by the Worker (auth.ts) and the schema generator (auth.cli.ts).
export function authPlugins(
	origin: string,
	company: {
		needsChoice: (userId: string) => Promise<boolean>;
		chosen: (userId: string, orgId: unknown) => Promise<string>;
	},
) {
	return [
		// Signs access tokens and publishes the public keys (JWKS).
		jwt(),
		// The OAuth 2.1 server, set up for MCP.
		mcp({
			loginPage: "/login",
			consentPage: "/consent",
			// The URL tokens are issued for. A token for any other audience is rejected.
			resource: `${origin}/mcp`,
			// Dynamic Client Registration: only the fallback for clients without CIMD.
			allowDynamicClientRegistration: true,
			allowUnauthenticatedClientRegistration: true,
			// A user in several companies picks one before consent.
			postLogin: {
				page: "/select-company",
				shouldRedirect: ({ user }) => company.needsChoice(user.id),
				consentReferenceId: ({ user, session }) =>
					company.chosen(user.id, session.activeOrganizationId),
			},
			// The chosen company travels inside the signed token.
			customAccessTokenClaims: ({ referenceId }) => ({ org_id: referenceId }),
		}),
		// Client ID Metadata Documents: the client's ID is a URL describing it.
		cimd({ fetchClientMetadataResource, metadataProfile: "mcp-2026-07-28" }),
		// Companies and roles. Whoever creates a company is its admin.
		organization({ creatorRole: "admin", requireEmailVerificationOnInvitation: true }),
	] as const;
}

export const baseOptions = {
	emailAndPassword: { enabled: true, minPasswordLength: 10 },
	// Counted in D1, because Workers memory is not shared between instances.
	rateLimit: { enabled: true, storage: "database" },
	// Cloudflare sets this header with the real client address.
	advanced: { ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] } },
} satisfies BetterAuthOptions;
