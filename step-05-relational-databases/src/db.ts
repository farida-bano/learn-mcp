import { env } from "cloudflare:workers";
import { Client } from "pg";

// One client per tool call: a Worker must not share a socket between requests.
export async function withDb<T>(run: (client: Client) => Promise<T>): Promise<T> {
	const client = new Client({
		connectionString: env.DATABASE_URL,
		connectionTimeoutMillis: 10_000,
	});
	// Without a listener, a dropped connection is an unhandled 'error' event.
	// Log the message only, never the connection string. Errors raised by our own
	// close are expected in Workers, so they are not logged.
	let closing = false;
	client.on("error", (error) => {
		if (!closing) console.error("Neon connection error:", error.message);
	});

	await client.connect();
	try {
		return await run(client);
	} finally {
		closing = true;
		// A failed close must not replace the query's own result or error.
		await client.end().catch((error: Error) => console.error("Neon close error:", error.message));
	}
}
