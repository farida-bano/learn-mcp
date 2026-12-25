import type { McpServer } from "@modelcontextprotocol/server";
import type { UserScope } from "../notes";
import { listNotes } from "./list-notes";
import { getNote } from "./get-note";
import { createNote } from "./create-note";
import { deleteNote } from "./delete-note";
import { listCompanyMembers } from "./list-company-members";

export function registerNotesTools(
	server: McpServer,
	scope: UserScope,
	onNotesChanged: () => void,
) {
	listNotes(server, scope);
	getNote(server, scope);
	createNote(server, scope, onNotesChanged);
	deleteNote(server, scope, onNotesChanged);
	listCompanyMembers(server, scope);
}
