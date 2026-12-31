// Who is calling, for which company, and what they may do. Resolved once per request.
import { env } from "cloudflare:workers";
import { findRole } from "./membership";

export type Tier = "shared" | "enterprise";

export type TenantContext = {
	orgId: string; // from the verified token only
	userId: string;
	role: string; // read from the membership table on every request
	tier: Tier;
	binding: string | null; // Hyperdrive binding name for an enterprise company
	requestId: string;
};

export type Permission =
	| "data:read"
	| "orders:write"
	| "members:list"
	| "members:manage"
	| "settings:write"
	| "policies:write";

const grants: Record<string, Permission[]> = {
	admin: [
		"data:read",
		"orders:write",
		"members:list",
		"members:manage",
		"settings:write",
		"policies:write",
	],
	member: ["data:read", "orders:write"],
};

// An unknown role may only read.
export const can = (ctx: { role: string }, permission: Permission) =>
	ctx.role.split(",").some((role) => (grants[role] ?? ["data:read"]).includes(permission));

// null = not a member of this company (any more).
export async function resolveTenant(userId: string, orgId: string): Promise<TenantContext | null> {
	const role = await findRole(userId, orgId);
	if (!role) return null;
	const row = await env.DB.prepare(
		`SELECT tier, database_binding AS binding FROM "tenants" WHERE org_id = ?1`,
	)
		.bind(orgId)
		.first<{ tier: Tier; binding: string | null }>();
	return {
		orgId,
		userId,
		role,
		tier: row?.tier ?? "shared",
		binding: row?.binding ?? null,
		requestId: crypto.randomUUID(),
	};
}
