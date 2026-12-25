import { z } from "zod";

export const category = z.enum(["learning", "business", "personal"]);
export const noteId = z.string().min(1).max(64)
  .describe("Exact note ID, as returned by list_notes or create_note");

export type Note = {
  id: string; title: string; content: string;
  category: z.infer<typeof category>;
};

export const noteSchema = z.object({
  id: z.string(), title: z.string(), content: z.string(), category,
});
export const key = (id: string) => `note:${id}`;

export function ok(text: string, data: Record<string, unknown>) {
  return { content: [{ type: "text" as const, text }], structuredContent: data };
}

export function fail(code: string, message: string, suggestion: string) {
  return {
    isError: true,
    content: [{ type: "text" as const, text: `${message} ${suggestion}` }],
    structuredContent: { error: { code, message, suggestion, recoverable: true } },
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