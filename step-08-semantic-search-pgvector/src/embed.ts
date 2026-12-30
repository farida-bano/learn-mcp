import { env } from "cloudflare:workers";
import { checkVectors, MODEL, TEST_MODEL, testEmbed } from "./embeddings";

// EMBEDDER=test is set only by the tests. The model's name travels with its
// vectors, so rows from different embedders are never compared.
export async function embed(texts: string[]): Promise<{ model: string; vectors: number[][] }> {
	if (!texts.length) throw new Error("Nothing to embed");
	if ((env as unknown as { EMBEDDER?: string }).EMBEDDER === "test") {
		return { model: TEST_MODEL, vectors: testEmbed(texts) };
	}
	// The binding's return type covers several response shapes; checkVectors verifies it.
	const result = (await env.AI.run(MODEL, { text: texts })) as { data?: unknown };
	return { model: MODEL, vectors: checkVectors(result.data, texts.length) };
}
