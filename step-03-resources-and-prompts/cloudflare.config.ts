import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
	worker: {
		name: "learn-mcp-step-03",
		compatibilityDate: "2026-12-23",
		entrypoint,
		env: {
			NOTES: bindings.kv({ id: "57d90b288d6d4d4c81fc128c2a0bd772" }),
		},
	},
});
