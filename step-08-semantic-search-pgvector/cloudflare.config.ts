import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
	worker: {
		name: "learn-mcp-step-08",
		compatibilityDate: "2026-12-28",
		// global_fetch_strictly_public: outbound fetches (client metadata) go only
		// to the public internet. Node.js compatibility is on by default.
		compatibilityFlags: ["global_fetch_strictly_public"],
		entrypoint,
		env: {
			// Auth data only: users, sessions, companies and OAuth clients.
			DB: bindings.d1({ id: "67f88d50-e47a-4c78-a705-902b2d3992cd" }),
			// A short-lived cache of company settings, keyed by company.
			SETTINGS: bindings.kv({ id: "29673379235548eb9e7b52678b311f4b" }),
			// Business data in Neon, through Hyperdrive as stockroom_app, caching off.
			// Local dev reads CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE
			// from the shell or .env (the dev branch).
			HYPERDRIVE: bindings.hyperdrive({ id: "6ccf445a756e4baca808ad542e6c0758" }),
			// An enterprise company's own database, in its own Neon project.
			HYPERDRIVE_ENTERPRISE: bindings.hyperdrive({
				id: "78a178e65b524bb7a1f83e6d0d451701",
			}),
			// Embeddings (bge-m3). Workers AI has no local version, so dev calls Cloudflare.
			AI: bindings.ai({ dev: { remote: true } }),
			// Signs session cookies. Set as a secret, never written in the code.
			BETTER_AUTH_SECRET: bindings.secret(),
		},
	},
});
