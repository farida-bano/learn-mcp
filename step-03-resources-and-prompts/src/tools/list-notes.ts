import type { McpServer } from "@modelcontextprotocol/server";
import { env } from "cloudflare:workers";
import { z } from "zod";
import { category, ok, safe, noteSchema } from "../notes";

export function listNotes(server: McpServer) {
	server.registerTool(
		"list_notes",
		{
			description: "List saved notes (ID, title, category). Use to browse or to find a note's ID.",
			outputSchema: z.object({ notes: z.array(noteSchema.omit({ content: true })) }),
			inputSchema: z.object({
				category: category.optional(),
				limit: z.number().int().min(1).max(100).default(20),
			}),
			annotations: { readOnlyHint: true },
		},
		async ({ category: wanted, limit }) =>
			safe(async () => {
				const notes: Record<string, unknown>[] = [];
				let cursor: string | undefined;
				do {
					const page = await env.NOTES.list<{ title: string; category: string }>({
						prefix: "note:",
						cursor,
					});
					for (const k of page.keys) {
						if (wanted && k.metadata?.category !== wanted) continue;
						notes.push({ id: k.name.slice(5), ...k.metadata });
					}
					cursor = page.list_complete ? undefined : page.cursor;
				} while (cursor && notes.length < limit);
				const result = notes.slice(0, limit);
				return ok(`Found ${result.length} notes.`, { notes: result });
			}),
	);
}
