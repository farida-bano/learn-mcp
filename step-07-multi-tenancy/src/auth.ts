import { betterAuth } from "better-auth";
import { env } from "cloudflare:workers";
import { authPlugins, baseOptions } from "./auth-options";
import { findRole } from "./membership";

const memberships = async (userId: string) =>
	(
		await env.DB.prepare(`SELECT organizationId FROM "member" WHERE userId = ?1 ORDER BY createdAt`)
			.bind(userId)
			.all<{ organizationId: string }>()
	).results;

// Created per request: Workers cannot share pending I/O between requests.
export function createAuth(origin: string) {
	const auth = betterAuth({
		...baseOptions,
		baseURL: origin,
		basePath: "/api/auth",
		secret: env.BETTER_AUTH_SECRET,
		// Better Auth detects D1 and uses it directly.
		database: env.DB,
		databaseHooks: {
			session: {
				create: {
					// On first sign-in, make a personal company. Always select a company.
					before: async (session) => {
						let [first] = await memberships(session.userId);
						if (!first) {
							const { adapter } = await auth.$context;
							const org = await adapter.create<Record<string, unknown>, { id: string }>({
								model: "organization",
								data: {
									name: "Personal",
									// Unique, so two sign-ins cannot create two companies.
									slug: `personal-${session.userId.toLowerCase()}`,
									createdAt: new Date(),
								},
							});
							await adapter.create({
								model: "member",
								data: {
									organizationId: org.id,
									userId: session.userId,
									role: "admin",
									createdAt: new Date(),
								},
							});
							first = { organizationId: org.id };
						}
						return { data: { ...session, activeOrganizationId: first.organizationId } };
					},
				},
			},
		},
		plugins: [
			...authPlugins(origin, {
				needsChoice: async (userId) => (await memberships(userId)).length > 1,
				chosen: async (userId, orgId) => {
					if (typeof orgId !== "string" || !(await findRole(userId, orgId))) {
						throw new Error("Choose a company you belong to");
					}
					return orgId;
				},
			}),
		],
	});
	return auth;
}
