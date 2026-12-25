import { z } from "zod";

export const category = z.enum(["learning", "business", "personal"]);

export const noteId = z
	.string()
	.min(1)
	.max(64)
	.describe("Exact note ID, as returned by list_notes or create_note");

export type Note = {
	id: string;
	title: string;
	content: string;
	category: z.infer<typeof category>;
};

// Built only from the verified token and the membership table, never from tool arguments.
export type UserScope = {
	orgId: string;
	userId: string;
	role: string;
};

export const noteSchema = z.object({
	id: z.string(),
	title: z.string(),
	content: z.string(),
	category,
});

// Every user's notes are isolated by company and user ID.
export const prefix = ({ orgId, userId }: UserScope) => `org:${orgId}:user:${userId}:note:`;

export const key = (scope: UserScope, id: string) => `${prefix(scope)}${id}`;

export function ok(text: string, data: Record<string, unknown>) {
	return {
		content: [{ type: "text" as const, text }],
		structuredContent: data,
	};
}

export function fail(code: string, message: string, suggestion: string, recoverable = true) {
	return {
		isError: true,
		content: [{ type: "text" as const, text: `${message} ${suggestion}` }],
		structuredContent: {
			error: { code, message, suggestion, recoverable },
		},
	};
}

export const notFound = (id: string) =>
	fail("NOTE_NOT_FOUND", `No note has ID '${id}'.`, "Use list_notes to find a valid ID.");

export async function safe<T>(run: () => Promise<T>) {
	try {
		return await run();
	} catch {
		return fail("STORAGE_UNAVAILABLE", "Note storage failed.", "Try again shortly.");
	}
}
