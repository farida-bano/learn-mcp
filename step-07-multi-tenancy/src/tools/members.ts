// Companies and members. No tool changes which company a token speaks for.
import type { McpServer } from "@modelcontextprotocol/server";
import { env } from "cloudflare:workers";
import { z } from "zod";
import { createAuth } from "../auth";
import { fail, ok } from "../result";
import type { UserScope } from "../scope";
import { can } from "../tenant";

const WEEK = 7 * 24 * 60 * 60 * 1000;

const forbidden = (action: string) =>
	fail("FORBIDDEN", `403 Forbidden: only a company admin can ${action}.`, "Ask an admin.", false);

// Better Auth's database adapter. Its HTTP endpoints need a browser session, not this token.
const adapterFor = async (origin: string) => (await createAuth(origin).$context).adapter;

export function registerMemberTools(server: McpServer, scope: UserScope, origin: string) {
	server.registerTool(
		"list_my_companies",
		{
			description:
				"List the companies you belong to and which one this connection speaks for. To work in another company, disconnect and reconnect the connector and choose it; no tool can switch.",
			inputSchema: z.strictObject({}),
			outputSchema: z.object({
				companies: z.array(z.object({ name: z.string(), role: z.string(), current: z.boolean() })),
				how_to_switch: z.string(),
			}),
			annotations: { readOnlyHint: true },
		},
		async () => {
			const { results } = await env.DB.prepare(
				`SELECT o.id, o.name, m.role FROM "member" m
				 JOIN "organization" o ON o.id = m.organizationId
				 WHERE m.userId = ?1 ORDER BY m.createdAt LIMIT 50`,
			)
				.bind(scope.userId)
				.all<{ id: string; name: string; role: string }>();
			const companies = results.map(({ id, name, role }) => ({
				name,
				role,
				current: id === scope.orgId,
			}));
			return ok(`You belong to ${companies.length} companies.`, {
				companies,
				how_to_switch: "Reconnect the connector and choose the other company.",
			});
		},
	);

	server.registerTool(
		"invite_member",
		{
			description:
				"Admin only. Invite a person to your company by email. No email is sent: tell them to sign in at this server's /invitations page. Their email must be verified before they can accept.",
			inputSchema: z.strictObject({
				email: z.email().max(200),
				role: z.enum(["member", "admin"]).default("member"),
			}),
			outputSchema: z.object({ email: z.string(), role: z.string(), accept_at: z.string() }),
			annotations: {
				readOnlyHint: false,
				destructiveHint: false,
				idempotentHint: true,
				openWorldHint: false,
			},
		},
		async ({ email, role }) => {
			if (!can(scope, "members:manage")) return forbidden("invite members");
			const address = email.toLowerCase();
			const existing = await env.DB.prepare(
				`SELECT 1 FROM "member" m JOIN "user" u ON u.id = m.userId
				 WHERE m.organizationId = ?1 AND lower(u.email) = ?2`,
			)
				.bind(scope.orgId, address)
				.first();
			if (existing) {
				return fail("ALREADY_MEMBER", "That person is already a member.", "Nothing to do.");
			}
			const adapter = await adapterFor(origin);
			// A newer invitation replaces an older pending one, so the role is the latest.
			await adapter.updateMany({
				model: "invitation",
				where: [
					{ field: "organizationId", value: scope.orgId },
					{ field: "email", value: address },
					{ field: "status", value: "pending" },
				],
				update: { status: "canceled" },
			});
			await adapter.create({
				model: "invitation",
				data: {
					organizationId: scope.orgId,
					email: address,
					role,
					status: "pending",
					expiresAt: new Date(Date.now() + WEEK),
					createdAt: new Date(),
					inviterId: scope.userId,
				},
			});
			return ok("Invitation saved. No email was sent.", {
				email: address,
				role,
				accept_at: `${origin}/invitations`,
			});
		},
	);

	server.registerTool(
		"remove_member",
		{
			description:
				"Admin only. Remove a person from your company by email. They lose access on their next call. Confirm with the user first.",
			inputSchema: z.strictObject({ email: z.email().max(200) }),
			outputSchema: z.object({ removed: z.string() }),
			annotations: {
				readOnlyHint: false,
				destructiveHint: true,
				idempotentHint: true,
				openWorldHint: false,
			},
		},
		async ({ email }) => {
			if (!can(scope, "members:manage")) return forbidden("remove members");
			const address = email.toLowerCase();
			const target = await env.DB.prepare(
				`SELECT m.id, m.role FROM "member" m JOIN "user" u ON u.id = m.userId
				 WHERE m.organizationId = ?1 AND lower(u.email) = ?2`,
			)
				.bind(scope.orgId, address)
				.first<{ id: string; role: string }>();
			const adapter = await adapterFor(origin);
			// Pending invitations go too, so the person cannot walk back in.
			await adapter.updateMany({
				model: "invitation",
				where: [
					{ field: "organizationId", value: scope.orgId },
					{ field: "email", value: address },
					{ field: "status", value: "pending" },
				],
				update: { status: "canceled" },
			});
			// The same answer for a stranger and for another company's member.
			if (!target) {
				return fail("NOT_FOUND", "No member with that email.", "Check list_company_members.");
			}
			if (target.role.split(",").includes("admin")) {
				const admins = await env.DB.prepare(
					`SELECT count(*) AS n FROM "member"
					 WHERE organizationId = ?1 AND instr(',' || role || ',', ',admin,') > 0`,
				)
					.bind(scope.orgId)
					.first<{ n: number }>();
				if ((admins?.n ?? 0) < 2) {
					return fail("LAST_ADMIN", "A company needs at least one admin.", "Add another first.");
				}
			}
			await adapter.delete({ model: "member", where: [{ field: "id", value: target.id }] });
			return ok("Member removed.", { removed: address });
		},
	);
}
