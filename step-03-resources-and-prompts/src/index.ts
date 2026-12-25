import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { env as bindings } from "cloudflare:workers";
import { key, type Note } from "./notes";
import type { NoteReader, NoteSummary } from "./note-reader";
import { registerNotesTools } from "./tools";
import { registerNoteResources } from "./resources/notes-resource";
import { registerNotePrompts } from "./prompts/note-prompts";

// Reads the same KV data the tools write, for resources.
const reader: NoteReader = {
	async list() {
		const notes: NoteSummary[] = [];
		let cursor: string | undefined;
		do {
			const page = await bindings.NOTES.list<{ title: string }>({ prefix: "note:", cursor });
			for (const k of page.keys) {
				const id = k.name.slice(5);
				notes.push({ id, title: k.metadata?.title ?? id });
			}
			cursor = page.list_complete ? undefined : page.cursor;
		} while (cursor);
		return notes;
	},
	async read(id) {
		const note = await bindings.NOTES.get<Note>(key(id), "json");
		return note && `# ${note.title}\n\nCategory: ${note.category}\n\n${note.content}`;
	},
};

// Only reaches clients holding an open subscriptions/listen stream on this handler.
function notesChanged() {
	mcpHandler.notify.resourcesChanged();
}

function createServer(): McpServer {
	const server = new McpServer(
		{ name: "learn-mcp-step-03", version: "1.0.0" },
		{ capabilities: { resources: { listChanged: true } } },
	);
	registerNotesTools(server, notesChanged);
	registerNoteResources(server, reader);
	registerNotePrompts(server);
	return server;
}

// The handler is stateless: createServer runs for every MCP request.
const mcpHandler = createMcpHandler(createServer);

export default {
	fetch(request, env, ctx): Response | Promise<Response> {
		if (new URL(request.url).pathname !== "/mcp") {
			return new Response("Not Found", { status: 404 });
		}
		return mcpHandler(request, env, ctx);
	},
} satisfies ExportedHandler<Env>;
