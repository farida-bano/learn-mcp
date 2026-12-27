import { env } from "cloudflare:workers";

// Read on every request, so a removed or demoted user loses access at once.
export async function findRole(userId: string, orgId: string): Promise<string | null> {
	const row = await env.DB.prepare(
		`SELECT role FROM "member" WHERE userId = ?1 AND organizationId = ?2`,
	)
		.bind(userId, orgId)
		.first<{ role: string }>();
	return row?.role ?? null;
}

export const isAdmin = (role: string) => role.split(",").includes("admin");
