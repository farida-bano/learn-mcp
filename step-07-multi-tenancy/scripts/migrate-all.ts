// Runs the numbered migrations on every tenant database: npm run migrate:all
// Each MIGRATE_DATABASE_URL* variable in .env.migrate is one database.
import { migrate } from "./migrate.ts";

const targets = Object.entries(process.env)
	.filter(([name, url]) => name.startsWith("MIGRATE_DATABASE_URL") && url)
	.sort(([a], [b]) => a.localeCompare(b));
if (!targets.length) throw new Error("Set MIGRATE_DATABASE_URL in .env.migrate");

for (const [name, url] of targets) {
	console.log(`--- ${name}`); // the variable name only, never the URL
	try {
		await migrate(url!);
	} catch (error) {
		const cause = (error as { cause?: { code?: string } }).cause;
		console.error(`${name} failed: ${(error as Error).message} ${cause?.code ?? ""}`);
		process.exit(1);
	}
}
console.log(`${targets.length} database(s) up to date.`);
