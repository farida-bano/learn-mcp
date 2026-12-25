import type { McpServer } from "@modelcontextprotocol/server";
import { env } from "cloudflare:workers";
import { z } from "zod";
import { category, key, ok, safe, noteSchema, type UserScope } from "../notes";

export function createNote(server: McpServer, scope: UserScope, onNotesChanged: () => void) {
	server.registerTool(
		"create_note",
		{
			description: "Save a new note. Use only when the user asks to save or remember something.",
			outputSchema: z.object({ note: noteSchema }),
			inputSchema: z.object({
				title: z.string().trim().min(1).max(120),
				content: z.string().min(1).max(10000),
				category: category.default("personal"),
			}),
		},
		async (input) =>
			safe(async () => {
				const note = { id: crypto.randomUUID(), ...input };
				await env.NOTES.put(key(scope, note.id), JSON.stringify(note), {
					metadata: { title: note.title, category: note.category },
				});
				onNotesChanged();
				return ok(`Saved "${note.title}".`, { note });
			}),
	);
}
