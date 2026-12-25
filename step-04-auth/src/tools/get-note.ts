import type { McpServer } from "@modelcontextprotocol/server";
import { env } from "cloudflare:workers";
import { z } from "zod";
import { key, noteId, notFound, ok, safe, type Note, noteSchema, type UserScope } from "../notes";

export function getNote(server: McpServer, scope: UserScope) {
	server.registerTool(
		"get_note",
		{
			description: "Get the full text of one note by ID. Use when the user wants to read it.",
			outputSchema: z.object({ note: noteSchema }),
			inputSchema: z.object({ note_id: noteId }),
			annotations: { readOnlyHint: true },
		},
		async ({ note_id }) =>
			safe(async () => {
				const note = await env.NOTES.get<Note>(key(scope, note_id), "json");
				return note ? ok(`Retrieved "${note.title}".`, { note }) : notFound(note_id);
			}),
	);
}
