import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vite-plus";

export default defineConfig({
	test: { globalSetup: ["./test/postgres.ts"] },
	plugins: [
		cloudflareTest(async ({ inject }) => {
			// The run's own local database, so a test can never reach Neon.
			process.env.CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE = inject("appUrl");
			return {
				config: true,
				miniflare: {
					// The server's queries run as stockroom_app, under row-level security.
					hyperdrives: { HYPERDRIVE: inject("appUrl") },
					// Test-only values; real secrets never go in the code.
					bindings: {
						BETTER_AUTH_SECRET: "test-only-secret-0123456789-0123456789",
						// The owner: for seeding, and for the query check.
						DATABASE_URL: inject("databaseUrl"),
						TEST_MIGRATIONS: await readD1Migrations("./migrations"),
					},
				},
			};
		}),
	],
});
