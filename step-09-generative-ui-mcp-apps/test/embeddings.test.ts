import { expect, it } from "vite-plus/test";
import { embed } from "../src/embed";
import { checkVectors, TEST_MODEL } from "../src/embeddings";
import { splitRules } from "../src/policies";

it("uses the test embedder, which gives the same vector every time", async () => {
	const first = await embed(["Opened items cannot be returned."]);
	const second = await embed(["Opened items cannot be returned."]);
	expect(first.model).toBe(TEST_MODEL);
	expect(first.vectors[0]).toHaveLength(1024);
	expect(second).toEqual(first);
});

it("refuses a vector of the wrong size", () => {
	expect(() => checkVectors([Array(768).fill(0)], 1)).toThrow("expected 1024 numbers, got 768");
	expect(() => checkVectors([], 1)).toThrow("expected 1 vectors");
});

it("makes one passage per rule, cited by its first line", () => {
	expect(splitRules("# Title\n\n1. First rule\n   goes on.\n2. Second rule\n")).toEqual([
		{ line: 3, content: "First rule goes on." },
		{ line: 5, content: "Second rule" },
	]);
});
