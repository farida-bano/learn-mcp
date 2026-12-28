// The only place that knows which database a company uses.
import { env } from "cloudflare:workers";
import type { Tier } from "./tenant";

export type DatabaseChoice = {
	tier?: Tier;
	binding?: string | null;
	connectionString?: string; // tests only
};

export function databaseFor(ctx: DatabaseChoice): string {
	if (ctx.connectionString) return ctx.connectionString;
	if (ctx.tier !== "enterprise") return env.HYPERDRIVE.connectionString;
	// Never fall back to the shared database for an enterprise company.
	const database = ctx.binding?.startsWith("HYPERDRIVE_")
		? (env as unknown as Record<string, Hyperdrive | undefined>)[ctx.binding]
		: undefined;
	if (!database) throw new Error("This company's database is not configured");
	return database.connectionString;
}
