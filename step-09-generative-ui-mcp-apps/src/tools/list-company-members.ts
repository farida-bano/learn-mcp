import type { McpServer } from "@modelcontextprotocol/server";
import { env } from "cloudflare:workers";
import { z } from "zod";
import { fail, ok } from "../result";
import type { UserScope } from "../scope";
import { can } from "../tenant";

export function listCompanyMembers(server: McpServer, scope: UserScope) {
	server.registerTool(
		"list_company_members",
		{
			description: "Admin only. List the people in your company with their roles.",
			outputSchema: z.object({
				members: z.array(z.object({ name: z.string(), email: z.string(), role: z.string() })),
			}),
			inputSchema: z.strictObject({}),
			annotations: { readOnlyHint: true },
		},
		async () => {
			if (!can(scope, "members:list")) {
				return fail(
					"FORBIDDEN",
					"403 Forbidden: only a company admin can list members.",
					"Ask an admin of your company for this list.",
					false,
				);
			}
			const { results } = await env.DB.prepare(
				`SELECT u.name, u.email, m.role FROM "member" m JOIN "user" u ON u.id = m.userId
				 WHERE m.organizationId = ?1 ORDER BY u.email LIMIT 100`,
			)
				.bind(scope.orgId)
				.all<{ name: string; email: string; role: string }>();
			return ok(`Found ${results.length} members.`, { members: results });
		},
	);
}
