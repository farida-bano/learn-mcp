import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
	worker: {
		name: "learn-mcp-step-04",
		compatibilityDate: "2026-12-23",
		// nodejs_compat: needed by Better Auth. global_fetch_strictly_public: outbound
		// fetches (client metadata) go only to the public internet.
		compatibilityFlags: ["nodejs_compat", "global_fetch_strictly_public"],
		entrypoint,
		env: {
			NOTES: bindings.kv({ id: "1986e8839ca54094b8f6d35fa134011d" }),
			// Auth data only: users, sessions, companies and OAuth clients.
			DB: bindings.d1({ id: "69836bdc-690f-45a4-9b51-d64247139245" }),
			// Signs session cookies. Set as a secret, never written in the code.
			BETTER_AUTH_SECRET: bindings.secret(),
		},
	},
});
