import type { McpServer } from "@modelcontextprotocol/server";
import { listNotes } from "./list-notes";
import { getNote } from "./get-note";
import { createNote } from "./create-note";
import { deleteNote } from "./delete-note";

export function registerNotesTools(server: McpServer) {
  for (const register of [listNotes, getNote, createNote, deleteNote]) register(server);
}