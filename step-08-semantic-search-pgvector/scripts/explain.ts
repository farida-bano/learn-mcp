// Shows how Postgres runs a policy search: node --env-file=.env.migrate scripts/explain.ts
// It adds a few sample passages inside a transaction that is rolled back.
import { Client } from "pg";
import { TEST_MODEL, testEmbed } from "../src/embeddings.ts";
import { storeDocument } from "../src/policies.ts";
import { PASSAGES_SQL } from "../src/search-sql.ts";

const url = process.env.MIGRATE_DATABASE_URL;
if (!url) throw new Error("Set MIGRATE_DATABASE_URL in .env.migrate");

const org = "explain-only";
const passages = Array.from({ length: 10 }, (_, i) => ({
	line: i + 1,
	content: `Sample rule number ${i + 1} about discounts and returns.`,
}));
const vectors = testEmbed(passages.map((p) => p.content));
const values = [org, JSON.stringify(vectors[0]), TEST_MODEL];

const client = new Client({ connectionString: url });
await client.connect();
try {
	await client.query("BEGIN");
	await client.query("SELECT set_config('app.tenant_id', $1, true)", [org]);
	const document = { documentId: "sample", title: "Sample", file: "sample.md", passages };
	await storeDocument(client, org, document, TEST_MODEL, vectors);

	const explain = async (heading: string) => {
		const { rows } = await client.query(`EXPLAIN (ANALYZE) ${PASSAGES_SQL}`, values);
		console.log(`\n${heading}`);
		for (const row of rows) {
			// The plan repeats the 1,024-number vector; shorten it.
			console.log(String(row["QUERY PLAN"]).replace(/'\[[^\]]*\]'/g, "'[vector]'"));
		}
	};
	await explain("1. What Postgres chooses by itself:");
	await client.query("SET LOCAL enable_seqscan = off");
	await client.query("SET LOCAL enable_sort = off");
	await explain("2. Pushed towards the index (for learning only):");

	const size = await client.query<{ bytes: number }>(
		`SELECT round(avg(pg_column_size(embedding) + pg_column_size(content)))::int AS bytes
		 FROM public.policy_passages WHERE org_id = $1`,
		[org],
	);
	const mb = ((size.rows[0]!.bytes * 1000) / 1_000_000).toFixed(1);
	console.log(`\nOne passage is about ${size.rows[0]!.bytes} bytes: about ${mb} MB per 1,000, before indexes.`);
} finally {
	await client.query("ROLLBACK").catch(() => {});
	await client.end();
}
