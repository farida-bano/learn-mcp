// Reading the policy files and embedding from your computer. Used by the loader and
// the eval.
import { readdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { checkVectors, MODEL, TEST_MODEL, testEmbed } from "../src/embeddings.ts";
import { splitRules, type PolicyDocument } from "../src/policies.ts";

const useTest = process.env.EMBEDDER === "test";
export const model = useTest ? TEST_MODEL : MODEL;

export function need(name: string): string {
	const value = process.env[name];
	if (!value) throw new Error(`Set ${name} (see .dev.vars.example)`);
	return value;
}

export async function embed(texts: string[]): Promise<number[][]> {
	if (useTest) return testEmbed(texts);
	// Not the CLOUDFLARE_* names: cf would pick those up and deploy with them.
	const account = need("WORKERS_AI_ACCOUNT_ID");
	const token = need("WORKERS_AI_API_TOKEN");
	const vectors: number[][] = [];
	for (let start = 0; start < texts.length; start += 50) {
		const batch = texts.slice(start, start + 50);
		const response = await fetch(
			`https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/${MODEL}`,
			{
				method: "POST",
				headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
				body: JSON.stringify({ text: batch }),
			},
		);
		// The status only, so nothing about the request is printed.
		if (!response.ok) throw new Error(`Workers AI request failed (HTTP ${response.status})`);
		const body = (await response.json()) as { result?: { data?: unknown } };
		vectors.push(...checkVectors(body.result?.data, batch.length));
	}
	return vectors;
}

// Plain path strings: the Workers types and Node's types disagree about URL objects.
export const root = join(dirname(fileURLToPath(import.meta.url)), "..");

export async function readPolicies(folder: string): Promise<PolicyDocument[]> {
	const path = join(root, "policies", folder);
	const names = (await readdir(path)).filter((n) => n.endsWith(".md")).sort();
	if (!names.length) throw new Error(`No policies in policies/${folder}`);
	return Promise.all(
		names.map(async (name) => {
			const text = await readFile(join(path, name), "utf8");
			const documentId = name.slice(0, -3);
			return {
				documentId,
				title: /^# (.+)$/m.exec(text)?.[1]?.trim() ?? documentId,
				file: `policies/${folder}/${name}`,
				passages: splitRules(text),
			};
		}),
	);
}
