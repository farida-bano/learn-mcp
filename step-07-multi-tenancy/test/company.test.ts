// Company settings, invitations and removal.
import { applyD1Migrations } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import { tenantKey } from "../src/tenant-keys";
import { callTool, connect, rpc } from "./client";

type Person = Awaited<ReturnType<typeof connect>>;

beforeAll(async () => {
	const { TEST_MIGRATIONS } = env as unknown as {
		TEST_MIGRATIONS: Parameters<typeof applyD1Migrations>[1];
	};
	await applyD1Migrations(env.DB, TEST_MIGRATIONS);
});

// The signed-in page's call: a browser session, not the connector's token.
const accept = (who: Person, invitationId: string) =>
	exports.default.fetch(
		new Request("https://example.com/api/auth/organization/accept-invitation", {
			method: "POST",
			headers: {
				"content-type": "application/json",
				origin: "https://example.com",
				cookie: who.cookie,
				"cf-connecting-ip": "10.9.9.9",
			},
			body: JSON.stringify({ invitationId }),
		}),
	);

const pendingInvitation = async (email: string) =>
	(await env.DB.prepare(`SELECT id FROM "invitation" WHERE email = ?1 AND status = 'pending'`)
		.bind(email)
		.first<{ id: string }>())!.id;

const verify = (userId: string) =>
	env.DB.prepare(`UPDATE "user" SET emailVerified = 1 WHERE id = ?1`).bind(userId).run();

const memberships = async (userId: string) =>
	(await env.DB.prepare(`SELECT count(*) AS n FROM "member" WHERE userId = ?1`)
		.bind(userId)
		.first<{ n: number }>())!.n;

const code = async (result: ReturnType<typeof callTool>) =>
	(await result).structuredContent?.error?.code;

describe("company settings", () => {
	it("are saved per company, cached, and cleared on update", async () => {
		const mine = await connect("settings-a@example.com");
		const other = await connect("settings-b@example.com");
		const read = async (who: Person) =>
			(await callTool(who.token, "get_company_settings")).structuredContent;
		const key = tenantKey(mine, "settings");

		expect(await read(mine)).toMatchObject({ currency: "PKR", fiscal_year_start: 7 });
		expect(await env.SETTINGS.get(key)).not.toBeNull();
		await callTool(mine.token, "update_company_settings", { currency: "USD" });
		expect(await env.SETTINGS.get(key)).toBeNull();
		expect(await read(mine)).toMatchObject({ currency: "USD", fiscal_year_start: 7 });
		await callTool(mine.token, "update_company_settings", { sales_threshold: 5000 });
		expect(await read(mine)).toMatchObject({ currency: "USD", sales_threshold: 5000 });
		expect(await read(other)).toMatchObject({ currency: "PKR", sales_threshold: 0 });
	});

	it("refuses members every admin tool", async () => {
		const user = await connect("plain@example.com");
		await env.DB.prepare(`UPDATE "member" SET role = 'member' WHERE userId = ?1`)
			.bind(user.userId)
			.run();
		const email = "someone@example.com";
		expect(await code(callTool(user.token, "update_company_settings", { currency: "USD" }))).toBe(
			"FORBIDDEN",
		);
		expect(await code(callTool(user.token, "invite_member", { email }))).toBe("FORBIDDEN");
		expect(await code(callTool(user.token, "remove_member", { email }))).toBe("FORBIDDEN");
		expect((await callTool(user.token, "get_company_settings")).isError).toBeFalsy();
	});
});

describe("invitations and removal", () => {
	it("accepts only the invited, verified user", async () => {
		const owner = await connect("owner@example.com");
		const guest = await connect("invitee@example.com");
		const stranger = await connect("stranger@example.com");
		const invited = await callTool(owner.token, "invite_member", { email: "invitee@example.com" });
		expect(invited.isError).toBeFalsy();
		const id = await pendingInvitation("invitee@example.com");

		expect((await accept(guest, id)).status).toBeGreaterThanOrEqual(400); // not verified
		await verify(stranger.userId);
		expect((await accept(stranger, id)).status).toBeGreaterThanOrEqual(400); // wrong email
		expect(await memberships(guest.userId)).toBe(1);
		await verify(guest.userId);
		expect((await accept(guest, id)).status).toBe(200);
		expect(await memberships(guest.userId)).toBe(2);

		const list = await callTool(guest.token, "list_my_companies");
		expect(list.structuredContent?.companies).toHaveLength(2);
	});

	it("cuts off a removed member on the next call, and keeps one admin", async () => {
		const first = await connect("first-admin@example.com");
		const second = await connect("second-admin@example.com");
		const email = "first-admin@example.com";
		expect(await code(callTool(first.token, "remove_member", { email }))).toBe("LAST_ADMIN");

		await callTool(first.token, "invite_member", {
			email: "second-admin@example.com",
			role: "admin",
		});
		await verify(second.userId);
		await accept(second, await pendingInvitation("second-admin@example.com"));
		expect((await callTool(first.token, "remove_member", { email })).isError).toBeFalsy();
		expect((await rpc(first.token, "tools/list", "", {})).status).toBe(403);
	});

	it("answers the same for a stranger and another company's member", async () => {
		const mine = await connect("same-a@example.com");
		await connect("same-b@example.com");
		const there = await callTool(mine.token, "remove_member", { email: "same-b@example.com" });
		const nowhere = await callTool(mine.token, "remove_member", { email: "nobody@example.com" });
		expect(there).toEqual(nowhere);
	});
});
