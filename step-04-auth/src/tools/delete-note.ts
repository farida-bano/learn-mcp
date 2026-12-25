import type { McpServer } from "@modelcontextprotocol/server";
import { env } from "cloudflare:workers";
import { z } from "zod";
import { key, noteId, notFound, ok, safe, type UserScope } from "../notes";

export function deleteNote(server: McpServer, scope: UserScope, onNotesChanged: () => void) {
	server.registerTool(
		"delete_note",
		{
			description: "Permanently delete a note. Use only when the user explicitly asks.",
			outputSchema: z.object({ deleted_id: z.string() }),
			inputSchema: z.object({ note_id: noteId }),
			annotations: { destructiveHint: true },
		},
		async ({ note_id }) =>
			safe(async () => {
				const k = key(scope, note_id);
				if ((await env.NOTES.get(k)) === null) return notFound(note_id);
				await env.NOTES.delete(k);
				onNotesChanged();
				return ok("Note deleted.", { deleted_id: note_id });
			}),
	);
}
