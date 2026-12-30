// Splitting and storing policy documents. Pure apart from the database client, so
// the loader script and (later) the Worker's admin tool can share it.
import type { Client } from "pg";

export type Passage = { line: number; content: string };

// One passage per numbered rule, cited by the line where the rule starts.
// Indented lines continue a rule; headings and other text are not stored.
export function splitRules(text: string): Passage[] {
	const passages: Passage[] = [];
	let current: Passage | undefined;
	for (const [index, line] of text.split(/\r?\n/).entries()) {
		const rule = /^\d+\.\s+(\S.*)$/.exec(line);
		if (rule) {
			current = { line: index + 1, content: rule[1]!.trim() };
			passages.push(current);
		} else if (current && /^\s+\S/.test(line)) {
			current.content += ` ${line.trim()}`;
		} else {
			current = undefined;
		}
	}
	if (!passages.length) throw new Error("No numbered rules found (lines such as '1. ...')");
	return passages;
}

export type PolicyDocument = {
	documentId: string;
	title: string;
	file: string;
	passages: Passage[];
};

// Call inside a transaction with app.tenant_id already set to orgId. org_id is
// named as well, because the owner role used by scripts skips row-level security.
export async function storeDocument(
	client: Client,
	orgId: string,
	document: PolicyDocument,
	model: string,
	vectors: number[][],
): Promise<void> {
	const { documentId, title, file, passages } = document;
	await client.query(
		`INSERT INTO public.policy_documents (org_id, document_id, title, file)
		 VALUES ($1, $2, $3, $4)
		 ON CONFLICT (org_id, document_id) DO UPDATE SET title = $3, file = $4`,
		[orgId, documentId, title, file],
	);
	// Replace the previous version, so a removed rule cannot be found again.
	await client.query("DELETE FROM public.policy_passages WHERE org_id = $1 AND document_id = $2", [
		orgId,
		documentId,
	]);
	for (const [i, passage] of passages.entries()) {
		await client.query(
			`INSERT INTO public.policy_passages
				(org_id, document_id, line, content, embedding, embedding_model)
			 VALUES ($1, $2, $3, $4, $5::vector, $6)`,
			[orgId, documentId, passage.line, passage.content, JSON.stringify(vectors[i]), model],
		);
	}
}
