import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { forTenant } from "../db";
import { embed } from "../embed";
import { splitRules, storeDocument, type Passage } from "../policies";
import { fail, ok, safe } from "../result";
import type { UserScope } from "../scope";
import { can } from "../tenant";

const MAX_RULES = 100;
const MAX_RULE_LENGTH = 1000;

export function registerPolicyDocuments(server: McpServer, scope: UserScope) {
	server.registerTool(
		"add_policy_document",
		{
			description:
				"Admin only. Add a sales policy for your company, or replace the one with the same file name: all its old rules are removed. Write each rule on its own numbered line ('1. ...'). Before replacing a policy, show the user the new text and ask them to confirm.",
			inputSchema: z.strictObject({
				title: z.string().trim().min(1).max(100),
				file_name: z
					.string()
					.regex(/^[a-z0-9-]{1,60}\.md$/, "Use a name such as warranty.md or credit-terms.md"),
				text: z.string().max(20_000).describe("The whole policy, with numbered rules"),
			}),
			outputSchema: z.object({ document_id: z.string(), rules: z.number() }),
			annotations: {
				readOnlyHint: false,
				destructiveHint: true, // replaces the old rules
				idempotentHint: true,
				openWorldHint: false,
			},
		},
		async ({ title, file_name, text }) => {
			if (!can(scope, "policies:write")) {
				return fail(
					"FORBIDDEN",
					"403 Forbidden: only a company admin can change policies.",
					"Ask an admin of your company.",
					false,
				);
			}
			let passages: Passage[];
			try {
				passages = splitRules(text);
			} catch {
				return fail("NO_RULES", "No numbered rules were found.", "Write lines such as '1. ...'.");
			}
			if (
				passages.length > MAX_RULES ||
				passages.some((p) => p.content.length > MAX_RULE_LENGTH)
			) {
				return fail(
					"TOO_LARGE",
					`A policy may have ${MAX_RULES} rules of ${MAX_RULE_LENGTH} characters each.`,
					"Shorten the rules or split the policy into two files.",
				);
			}

			// Embedded before the transaction opens, so no connection waits on the model.
			let embedded: Awaited<ReturnType<typeof embed>>;
			try {
				embedded = await embed(passages.map((p) => p.content));
			} catch (error) {
				console.error("Embedding error:", error instanceof Error ? error.message : error);
				return fail("EMBEDDING_UNAVAILABLE", "The policy could not be embedded.", "Try again.");
			}

			return safe(async () => {
				const documentId = file_name.slice(0, -3);
				const document = { documentId, title, file: file_name, passages };
				await forTenant(scope, (db) =>
					storeDocument(db, scope.orgId, document, embedded.model, embedded.vectors),
				);
				const saved = { document_id: documentId, rules: passages.length };
				return ok("Policy saved.", saved);
			});
		},
	);
}
