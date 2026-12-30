// add_policy_document: admins only, replaces the old rules, stays in one company.
import { applyD1Migrations } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeAll, expect, it } from "vite-plus/test";
import { callTool, connect } from "./client";

type Company = Awaited<ReturnType<typeof connect>>;

beforeAll(async () => {
	const { TEST_MIGRATIONS } = env as unknown as {
		TEST_MIGRATIONS: Parameters<typeof applyD1Migrations>[1];
	};
	await applyD1Migrations(env.DB, TEST_MIGRATIONS);
});

const OLD = "Printers carry a one year warranty.";
const NEW = "Printers carry a two year warranty.";

const add = (who: Company, text: string) =>
	callTool(who.token, "add_policy_document", {
		title: "Warranty",
		file_name: "warranty.md",
		text,
	});

const found = async (who: Company, question: string) => {
	const reply = await callTool(who.token, "search_sales_policy", { question });
	return (reply.structuredContent?.passages ?? []).map((p: { content: string }) => p.content);
};

it("adds and replaces a policy for one company, and only for an admin", async () => {
	const a = await connect("policy-a@example.com");
	const b = await connect("policy-b@example.com");

	const added = await add(a, `# Warranty\n\n1. ${OLD}\n`);
	expect(added.structuredContent).toEqual({ document_id: "warranty", rules: 1 });
	expect(await found(a, OLD)).toEqual([OLD]);
	expect(await found(b, OLD)).toEqual([]);

	await add(a, `# Warranty\n\n1. ${NEW}\n`);
	expect(await found(a, OLD)).toEqual([NEW]);

	const bad = await add(a, "Printers carry a warranty.");
	expect(bad.structuredContent?.error?.code).toBe("NO_RULES");

	await env.DB.prepare(`UPDATE "member" SET role = 'member' WHERE userId = ?1`)
		.bind(a.userId)
		.run();
	const refused = await add(a, `1. ${OLD}\n`);
	expect(refused.structuredContent?.error?.code).toBe("FORBIDDEN");
	expect(await found(a, OLD)).toEqual([NEW]);
});
