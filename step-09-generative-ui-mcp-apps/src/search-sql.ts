// The search queries and thresholds, shared by the Worker and the eval script, so
// the eval measures what the tools really run. No Workers-only imports here.
import { MODEL, TEST_MODEL } from "./embeddings.ts";

// The lowest similarity accepted, per model. Tune with npm run eval:retrieval.
// bge-m3 on the question set: off-topic questions scored up to 0.50, and the
// weakest correct rule about 0.60, so 0.55 sits between them.
export const POLICY_THRESHOLD: Record<string, number> = { [MODEL]: 0.55, [TEST_MODEL]: 0.3 };
export const PRODUCT_THRESHOLD: Record<string, number> = { [MODEL]: 0.5, [TEST_MODEL]: 0.3 };

// $1 company, $2 the question's vector, $3 model.
// ORDER BY the distance itself, so a vector index can be used later.
export const PASSAGES_SQL = `
	SELECT p.document_id, d.title, d.file, p.line, p.content,
		(1 - (p.embedding <=> $2::vector))::float8 AS similarity
	FROM public.policy_passages p
	JOIN public.policy_documents d ON d.org_id = p.org_id AND d.document_id = p.document_id
	WHERE p.org_id = $1 AND p.embedding_model = $3
	ORDER BY p.embedding <=> $2::vector
	LIMIT 3`;

// Product codes (letters then digits, such as ST26) are matched exactly as well,
// because meaning search can score a bare code below the threshold.
export function codePattern(query: string): string | null {
	const codes = query.match(/\b[A-Za-z]{2,}\d{2,}\b/g);
	// Only letters and digits reach the pattern. \m and \M mark whole words.
	return codes ? `\\m(${codes.join("|")})\\M` : null;
}

// Exact code matches first, then close meanings, without repeats.
export function mergeProducts<T extends { product_id: number; similarity: number }>(
	coded: T[],
	meaning: T[],
	threshold: number,
	limit: number,
): T[] {
	const seen = new Set(coded.map((row) => row.product_id));
	const close = meaning.filter((row) => row.similarity >= threshold && !seen.has(row.product_id));
	return [...coded, ...close].slice(0, limit);
}

// $1 company, $2 the query's vector, $3 model, $4 limit, $5 code pattern.
export const CODE_SQL = `
	SELECT p.product_id, p.name, c.name AS category, p.unit_price::float8 AS unit_price,
		p.description, (1 - (p.description_embedding <=> $2::vector))::float8 AS similarity
	FROM public.products p
	JOIN public.categories c ON c.org_id = p.org_id AND c.category_id = p.category_id
	WHERE p.org_id = $1 AND p.description_embedding_model = $3 AND p.description ~* $5
	ORDER BY p.product_id
	LIMIT $4`;

// $1 company, $2 the query's vector, $3 model, $4 limit.
export const PRODUCTS_SQL = `
	SELECT p.product_id, p.name, c.name AS category, p.unit_price::float8 AS unit_price,
		p.description, (1 - (p.description_embedding <=> $2::vector))::float8 AS similarity
	FROM public.products p
	JOIN public.categories c ON c.org_id = p.org_id AND c.category_id = p.category_id
	WHERE p.org_id = $1 AND p.description_embedding_model = $3
	ORDER BY p.description_embedding <=> $2::vector
	LIMIT $4`;
