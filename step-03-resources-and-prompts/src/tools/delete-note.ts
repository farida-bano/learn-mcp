import type { McpServer } from "@modelcontextprotocol/server";
import { env } from "cloudflare:workers";
import { z } from "zod";
import { key, noteId, notFound, ok, safe } from "../notes";

export function deleteNote(server: McpServer, onNotesChanged: () => void) {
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
				if ((await env.NOTES.get(key(note_id))) === null) return notFound(note_id);
				await env.NOTES.delete(key(note_id));
				onNotesChanged();
				return ok("Note deleted.", { deleted_id: note_id });
			}),
	);
}
