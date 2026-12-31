import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vite-plus";

export default defineConfig({
	test: { globalSetup: ["./test/postgres.ts"] },
	plugins: [
		cloudflareTest(async ({ inject }) => {
			// The run's own local databases, so a test can never reach Neon.
			process.env.CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE = inject("appUrl");
			process.env.CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE_ENTERPRISE =
				inject("enterpriseAppUrl");
			return {
				config: true,
				// Tests never connect to Cloudflare, so they need no network and no login.
				remoteBindings: false,
				miniflare: {
					// The server's queries run as stockroom_app, under row-level security.
					hyperdrives: {
						HYPERDRIVE: inject("appUrl"),
						HYPERDRIVE_ENTERPRISE: inject("enterpriseAppUrl"),
					},
					// Test-only values; real secrets never go in the code.
					bindings: {
						BETTER_AUTH_SECRET: "test-only-secret-0123456789-0123456789",
						// The word-counting test embedder instead of Workers AI.
						EMBEDDER: "test",
						// The owners: for seeding, and for the query check.
						DATABASE_URL: inject("databaseUrl"),
						DATABASE_URL_ENTERPRISE: inject("enterpriseUrl"),
						TEST_MIGRATIONS: await readD1Migrations("./migrations"),
					},
				},
			};
		}),
	],
});
