// Applies db/migrations/NNN_name.sql in order, once each. Run with: npm run migrate
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "pg";

const folder = join(fileURLToPath(import.meta.url), "../../db/migrations");

// Exported so the tests can run the same migrations against their own database.
export async function migrate(connectionString: string): Promise<void> {
	const files = (await readdir(folder)).filter((name) => name.endsWith(".sql")).sort();
	const numbers = new Set<string>();
	for (const name of files) {
		const number = /^(\d{3})_[a-z0-9_]+\.sql$/.exec(name)?.[1];
		if (!number) throw new Error(`Bad migration name: ${name} (expected 001_name.sql)`);
		if (numbers.has(number)) throw new Error(`Two migrations are numbered ${number}`);
		numbers.add(number);
	}

	const client = new Client({ connectionString });
	client.on("error", (error) => console.error("Database connection error:", error.message));
	await client.connect();
	try {
		// Held until the connection closes, so two runs cannot overlap.
		// Needs a direct connection string, not the pooled one.
		await client.query("SELECT pg_advisory_lock(hashtext('learn-mcp-migrations'))");
		await client.query(`
			CREATE TABLE IF NOT EXISTS schema_migrations (
				filename   text PRIMARY KEY,
				checksum   text NOT NULL,
				applied_at timestamptz NOT NULL DEFAULT now()
			)`);
		const { rows } = await client.query<{ filename: string; checksum: string }>(
			"SELECT filename, checksum FROM schema_migrations",
		);
		const applied = new Map(rows.map((row) => [row.filename, row.checksum]));
		for (const name of applied.keys()) {
			if (!files.includes(name)) throw new Error(`Applied migration is missing: ${name}`);
		}

		for (const name of files) {
			const sql = await readFile(join(folder, name), { encoding: "utf8" });
			// Ignore Windows line endings, so a checkout on another OS matches.
			const checksum = createHash("sha256").update(sql.replaceAll("\r\n", "\n")).digest("hex");
			const previous = applied.get(name);
			if (previous === checksum) continue;
			if (previous) throw new Error(`${name} was edited after it ran. Add a new file instead.`);

			// The change and its record commit together, or neither does.
			await client.query("BEGIN");
			try {
				await client.query(sql);
				await client.query("INSERT INTO schema_migrations (filename, checksum) VALUES ($1, $2)", [
					name,
					checksum,
				]);
				await client.query("COMMIT");
			} catch (error) {
				await client.query("ROLLBACK");
				throw new Error(`Migration ${name} failed`, { cause: error });
			}
			console.log(`Applied ${name}`);
		}
		console.log("Migrations are up to date.");
	} finally {
		await client.end();
	}
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const url = process.env.MIGRATE_DATABASE_URL;
	if (!url) throw new Error("Set MIGRATE_DATABASE_URL in .env.migrate (direct connection string)");
	await migrate(url);
}
