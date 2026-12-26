import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
	worker: {
		name: "learn-mcp-step-06",
		compatibilityDate: "2026-12-26",
		// global_fetch_strictly_public: outbound fetches (client metadata) go only
		// to the public internet. Node.js compatibility is on by default.
		compatibilityFlags: ["global_fetch_strictly_public"],
		entrypoint,
		env: {
			// Auth data only: users, sessions, companies and OAuth clients.
			DB: bindings.d1({ id: "6565afd8-ca09-4ac7-adbd-0d228a84a9e2" }),
			// Business data in Neon, through Hyperdrive as stockroom_app, caching off.
			// Local dev reads CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE
			// from the shell or .env (the dev branch).
			HYPERDRIVE: bindings.hyperdrive({ id: "6361e6b792de4486a0c4a44bb2f4a4f2" }),
			// Signs session cookies. Set as a secret, never written in the code.
			BETTER_AUTH_SECRET: bindings.secret(),
		},
	},
});
