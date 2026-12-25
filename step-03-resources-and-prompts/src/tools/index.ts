import type { McpServer } from "@modelcontextprotocol/server";
import { listNotes } from "./list-notes";
import { getNote } from "./get-note";
import { createNote } from "./create-note";
import { deleteNote } from "./delete-note";

export function registerNotesTools(server: McpServer, onNotesChanged: () => void) {
	listNotes(server);
	getNote(server);
	createNote(server, onNotesChanged);
	deleteNote(server, onNotesChanged);
}
