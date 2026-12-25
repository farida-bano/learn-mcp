import { env } from "cloudflare:workers";
import { key, prefix, type Note, type UserScope } from "./notes";

export interface NoteSummary {
	id: string;
	title: string;
}

export interface NoteReader {
	list(): Promise<NoteSummary[]>;
	read(id: string): Promise<string | null>;
}

// Resources read through this, so they are limited to the same user as the tools.
export function createNoteReader(scope: UserScope): NoteReader {
	const start = prefix(scope);
	return {
		async list() {
			const notes: NoteSummary[] = [];
			let cursor: string | undefined;
			do {
				const page = await env.NOTES.list<{ title: string }>({ prefix: start, cursor });
				for (const k of page.keys) {
					const id = k.name.slice(start.length);
					notes.push({ id, title: k.metadata?.title ?? id });
				}
				cursor = page.list_complete ? undefined : page.cursor;
			} while (cursor);
			return notes;
		},
		async read(id) {
			const note = await env.NOTES.get<Note>(key(scope, id), "json");
			return note && `# ${note.title}\n\nCategory: ${note.category}\n\n${note.content}`;
		},
	};
}
