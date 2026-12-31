// Measures search on the question set: npm run eval:retrieval
// Everything it writes is inside one transaction that is rolled back, so nothing
// stays in the database. It uses the same SQL as the tools.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { Client } from "pg";
import { storeDocument } from "../src/policies.ts";
import {
	CODE_SQL,
	codePattern,
	mergeProducts,
	PASSAGES_SQL,
	POLICY_THRESHOLD,
	PRODUCT_THRESHOLD,
	PRODUCTS_SQL,
} from "../src/search-sql.ts";
import { copyDemo } from "./copy-demo.ts";
import { embed, model, need, readPolicies, root } from "./embedding-input.ts";

type Question = {
	company: "a" | "b";
	question: string;
	expected: "abstain" | { document: string; line: number };
};
type CodeQuestion = { company: "a" | "b"; question: string; product: string };

const set = JSON.parse(
	await readFile(join(root, "evals", "retrieval.json"), "utf8"),
) as {
	minimums: Record<string, { found: number; abstained: number; codes?: number }>;
	questions: Question[];
	product_codes: CodeQuestion[];
};
const companies = ["a", "b"] as const;
const orgOf = (company: string) => `eval-${company}`;

const client = new Client({ connectionString: need("MIGRATE_DATABASE_URL") });
client.on("error", (error) => console.error("Database connection error:", error.message));
await client.connect();

// Embed everything first, so the transaction never waits on the model.
const policies = [];
for (const company of companies) {
	for (const document of await readPolicies(`company-${company}`)) {
		const vectors = await embed(document.passages.map((p) => p.content));
		policies.push({ company, document, vectors });
	}
}
const demo = await client.query<{ product_id: number; description: string }>(
	`SELECT product_id, description FROM public.products
	 WHERE org_id = 'demo' AND description IS NOT NULL ORDER BY product_id`,
);
const productVectors = await embed(demo.rows.map((p) => p.description));
const questionVectors = await embed(set.questions.map((q) => q.question));
const codeVectors = await embed(set.product_codes.map((q) => q.question));

const scored: { question: Question; top: { document_id: string; line: number; similarity: number }[] }[] = [];
const codeResults: string[] = [];
let byMeaning = 0;
let byWords = 0;
let byHybrid = 0;
try {
	await client.query("BEGIN");
	const asCompany = (orgId: string) =>
		client.query("SELECT set_config('app.tenant_id', $1, true)", [orgId]);
	for (const company of companies) {
		const orgId = orgOf(company);
		await copyDemo(client, orgId);
		await asCompany(orgId);
		for (const policy of policies.filter((p) => p.company === company)) {
			await storeDocument(client, orgId, policy.document, model, policy.vectors);
		}
		for (const [i, product] of demo.rows.entries()) {
			await client.query(
				`UPDATE public.products
				 SET description_embedding = $3::vector, description_embedding_model = $4
				 WHERE org_id = $1 AND product_id = $2`,
				[orgId, product.product_id, JSON.stringify(productVectors[i]), model],
			);
		}
	}

	for (const [i, question] of set.questions.entries()) {
		const orgId = orgOf(question.company);
		await asCompany(orgId);
		const { rows } = await client.query(PASSAGES_SQL, [
			orgId,
			JSON.stringify(questionVectors[i]),
			model,
		]);
		scored.push({ question, top: rows });
	}

	for (const [i, { company, question, product }] of set.product_codes.entries()) {
		const orgId = orgOf(company);
		await asCompany(orgId);
		const meaning = await client.query<{ name: string; similarity: number }>(PRODUCTS_SQL, [
			orgId,
			JSON.stringify(codeVectors[i]),
			model,
			3,
		]);
		// Any of the question's words may match; the best match comes first.
		const words = await client.query<{ name: string }>(
			`WITH q AS (
				SELECT replace(plainto_tsquery('english', $2)::text, '&', '|')::tsquery AS query
			 )
			 SELECT p.name FROM public.products p, q
			 WHERE p.org_id = $1 AND to_tsvector('english', p.description) @@ q.query
			 ORDER BY ts_rank(to_tsvector('english', p.description), q.query) DESC, p.product_id
			 LIMIT 3`,
			[orgId, question],
		);
		const hit = meaning.rows.find(
			(row) => row.name === product && row.similarity >= PRODUCT_THRESHOLD[model]!,
		);
		const wordHit = words.rows.some((row) => row.name === product);
		const pattern = codePattern(question);
		const coded = pattern
			? (
					await client.query(CODE_SQL, [
						orgId,
						JSON.stringify(codeVectors[i]),
						model,
						3,
						pattern,
					])
				).rows
			: [];
		const hybrid = mergeProducts(coded, meaning.rows as never[], PRODUCT_THRESHOLD[model]!, 3);
		byHybrid += (hybrid as { name: string }[]).some((row) => row.name === product) ? 1 : 0;
		byMeaning += hit ? 1 : 0;
		byWords += wordHit ? 1 : 0;
		const best = meaning.rows.map((r) => `${r.name} ${r.similarity.toFixed(2)}`).join(", ");
		codeResults.push(
			`${company}: ${question}\n   meaning ${hit ? "found" : "MISSED"} (${best})\n   words   ${wordHit ? "found" : "MISSED"} (${words.rows.map((r) => r.name).join(", ") || "nothing"})`,
		);
	}
} finally {
	await client.query("ROLLBACK").catch(() => {});
	await client.end();
}

// found: the expected rule is in the top three and at or above the threshold.
function score(threshold: number) {
	let found = 0;
	let abstained = 0;
	for (const { question, top } of scored) {
		const kept = top.filter((row) => row.similarity >= threshold);
		const { expected } = question;
		if (expected === "abstain") abstained += kept.length ? 0 : 1;
		else if (kept.some((r) => r.document_id === expected.document && r.line === expected.line))
			found++;
	}
	return { found, abstained };
}

const answerable = scored.filter((s) => s.question.expected !== "abstain").length;
const offTopic = scored.length - answerable;

console.log(`Model: ${model}\n`);
for (const { question, top } of scored) {
	const { expected } = question;
	const want = expected === "abstain" ? "abstain" : `${expected.document}:${expected.line}`;
	const got = top.map((r) => `${r.document_id}:${r.line} ${r.similarity.toFixed(2)}`).join(", ");
	console.log(`${question.company}: ${question.question}\n   want ${want}; top three ${got}`);
}

console.log("\nThreshold  found  abstained");
for (let step = 6; step <= 14; step++) {
	const threshold = step / 20;
	const { found, abstained } = score(threshold);
	console.log(`${threshold.toFixed(2)}       ${found}/${answerable}   ${abstained}/${offTopic}`);
}

console.log(`\nProduct codes\n${codeResults.join("\n")}`);
console.log(`Found by meaning ${byMeaning}/${set.product_codes.length}, by words ${byWords}/${set.product_codes.length}, by hybrid (what find_products does) ${byHybrid}/${set.product_codes.length}`);
const minimumCodes = set.minimums[model]?.codes;
if (minimumCodes !== undefined && byHybrid < minimumCodes) {
	console.error(`FAILED: product codes below the minimum (${minimumCodes})`);
	process.exitCode = 1;
}

const threshold = POLICY_THRESHOLD[model]!;
const result = score(threshold);
console.log(
	`\nAt ${threshold}: found in top three ${result.found}/${answerable}, correct abstentions ${result.abstained}/${offTopic}`,
);
const minimum = set.minimums[model];
if (!minimum) {
	console.log(`No minimums recorded for ${model}; nothing to fail against.`);
} else if (result.found < minimum.found || result.abstained < minimum.abstained) {
	console.error(`FAILED: below the minimums (${minimum.found} found, ${minimum.abstained} abstained)`);
	process.exitCode = 1;
}
