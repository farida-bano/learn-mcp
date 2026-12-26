import { env } from "cloudflare:workers";
import { Client } from "pg";

// orgId comes from the verified token (UserScope), never from tool input.
// connectionString is only for tests, which run the same queries as another role.
export type TenantCtx = { orgId: string; connectionString?: string };

// The only way to the business database: one client and one transaction per call.
export async function forTenant<T>(ctx: TenantCtx, run: (client: Client) => Promise<T>): Promise<T> {
	const client = new Client({
		connectionString: ctx.connectionString ?? env.HYPERDRIVE.connectionString,
		connectionTimeoutMillis: 10_000,
	});
	let closing = false;
	client.on("error", (error) => {
		if (!closing) console.error("Database connection error:", error.message);
	});

	try {
		await client.connect();
		await client.query("BEGIN");
		// true = this transaction only, so a pooled connection never keeps a company.
		await client.query("SELECT set_config('app.tenant_id', $1, true)", [ctx.orgId]);
		const result = await run(client);
		await client.query("COMMIT");
		return result;
	} catch (error) {
		await client.query("ROLLBACK").catch(() => {});
		// Postgres messages can quote row values, so only the code goes further.
		const { severity, code } = error as { severity?: string; code?: string };
		if (severity) throw new Error(`Database error ${code}`);
		throw error;
	} finally {
		closing = true;
		await client.end().catch(() => {});
	}
}
