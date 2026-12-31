// Shared by the Worker (embed.ts) and the scripts on your computer, so it must not
// import anything that only exists in Workers.
export const MODEL = "@cf/baai/bge-m3";
export const TEST_MODEL = "test-lexicon-v1";
export const DIMENSIONS = 1024;

// A short or missing vector must stop everything, not be stored.
export function checkVectors(value: unknown, count: number): number[][] {
	if (!Array.isArray(value) || value.length !== count) {
		throw new Error(`Embedding failed: expected ${count} vectors`);
	}
	for (const vector of value) {
		if (
			!Array.isArray(vector) ||
			vector.length !== DIMENSIONS ||
			!vector.every((n) => Number.isFinite(n))
		) {
			const length = Array.isArray(vector) ? vector.length : "no";
			throw new Error(`Embedding failed: expected ${DIMENSIONS} numbers, got ${length}`);
		}
	}
	return value as number[][];
}

// The test embedder is NOT a model. It counts words, after mapping a few words that
// mean the same thing to one name. It proves the wiring, not the search quality.
const STOP = new Set(
	"a an and are be before by can do does for from have how i if in is it its many may my of on or our the their them they this to we what who with within you your".split(
		" ",
	),
);
const SAME: Record<string, string[]> = {
	discount: ["discount", "knock", "cheaper", "price"],
	bulk: ["bulk", "large", "bigger", "buyers"],
	return: ["return", "returned", "back", "send", "bring"],
	opened: ["opened", "open", "box"],
	damaged: ["damaged", "broken", "faulty"],
	refund: ["refund", "money", "credit"],
	pay: ["pay", "paid", "payment", "invoice"],
	late: ["late", "overdue"],
	approval: ["approval", "approve", "approves"],
};
const CONCEPT = new Map(
	Object.entries(SAME).flatMap(([name, words]) => words.map((word) => [word, name] as const)),
);

// FNV-1a: the same word lands in the same place in Node and in Workers.
function slot(word: string): number {
	let hash = 0x811c9dc5;
	for (const char of word) hash = Math.imul(hash ^ char.charCodeAt(0), 0x01000193);
	return (hash >>> 0) % DIMENSIONS;
}

export function testEmbed(texts: string[]): number[][] {
	return texts.map((text) => {
		const vector = Array.from({ length: DIMENSIONS }, () => 0);
		for (const word of text.toLowerCase().match(/[a-z0-9]+/g) ?? []) {
			if (!STOP.has(word)) vector[slot(CONCEPT.get(word) ?? word)]! += 1;
		}
		const length = Math.hypot(...vector);
		// Cosine distance is undefined for an all-zero vector.
		if (!length) vector[0] = 1;
		return length ? vector.map((n) => n / length) : vector;
	});
}
