import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vite-plus";

export default defineConfig({
	test: { globalSetup: ["./test/postgres.ts"] },
	plugins: [
		cloudflareTest(async ({ inject }) => ({
			config: true,
			miniflare: {
				// Test-only values; real secrets never go in the code.
				bindings: {
					BETTER_AUTH_SECRET: "test-only-secret-0123456789-0123456789",
					// The run's own local database, so a test can never reach Neon.
					DATABASE_URL: inject("databaseUrl"),
					TEST_MIGRATIONS: await readD1Migrations("./migrations"),
				},
			},
		})),
	],
});
