import { McpServer, ResourceTemplate } from "@modelcontextprotocol/server";
import type { NoteReader } from "../note-reader";

export function registerNoteResources(server: McpServer, notes: NoteReader) {
	// Fixed URI: saare notes ki list
	server.registerResource(
		"notes-index",
		"notes://index",
		{
			title: "Notes index",
			description: "IDs and titles of all notes",
			mimeType: "application/json",
		},
		async (uri) => ({
			contents: [
				{
					uri: uri.href,
					mimeType: "application/json",
					text: JSON.stringify(await notes.list()),
				},
			],
		}),
	);

	// Template: ek note, ID ke zariye
	server.registerResource(
		"note",
		new ResourceTemplate("note://{id}", {
			list: async () => ({
				resources: (await notes.list()).map((n) => ({
					uri: `note://${encodeURIComponent(n.id)}`,
					name: n.title,
					mimeType: "text/markdown",
				})),
			}),
			complete: {
				id: async (value) =>
					(await notes.list())
						.map((n) => n.id)
						.filter((id) => id.startsWith(value))
						.slice(0, 20),
			},
		}),
		{ title: "Note", description: "The text of one note", mimeType: "text/markdown" },
		async (uri, { id }) => {
			const noteId = decodeURIComponent(String(id));
			const text = await notes.read(noteId);
			if (text === null) throw new Error(`Note not found: ${noteId}`);
			return { contents: [{ uri: uri.href, mimeType: "text/markdown", text }] };
		},
	);
}
