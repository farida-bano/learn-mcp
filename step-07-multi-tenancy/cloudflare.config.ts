import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
	worker: {
		name: "learn-mcp-step-07",
		compatibilityDate: "2026-12-27",
		// global_fetch_strictly_public: outbound fetches (client metadata) go only
		// to the public internet. Node.js compatibility is on by default.
		compatibilityFlags: ["global_fetch_strictly_public"],
		entrypoint,
		env: {
			// Auth data only: users, sessions, companies and OAuth clients.
			DB: bindings.d1({ id: "2ab8205f-1517-4fd1-a2d9-773b678af5be" }),
			// A short-lived cache of company settings, keyed by company.
			SETTINGS: bindings.kv({ id: "d2e01ffebead41abb8c74592ef6a4472" }),
			// Business data in Neon, through Hyperdrive as stockroom_app, caching off.
			// Local dev reads CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE
			// from the shell or .env (the dev branch).
			HYPERDRIVE: bindings.hyperdrive({ id: "28b02f46838c414ba93576ceb6533ca0" }),
			// An enterprise company's own database, in its own Neon project.
			HYPERDRIVE_ENTERPRISE: bindings.hyperdrive({ id: "55304eb6d331404ea6191e2f691f3c15" }),
			// Signs session cookies. Set as a secret, never written in the code.
			BETTER_AUTH_SECRET: bindings.secret(),
		},
	},
});
