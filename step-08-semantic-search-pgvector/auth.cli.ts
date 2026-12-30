// Used only by `npx auth generate`. It describes the same tables using an empty SQLite
// database, which has the same SQL dialect as D1.
import { DatabaseSync } from "node:sqlite";
import { betterAuth } from "better-auth";
import { authPlugins, baseOptions } from "./src/auth-options";

export const auth = betterAuth({
	...baseOptions,
	baseURL: "http://localhost:5173",
	secret: "schema-generation-only-not-a-real-secret",
	database: new DatabaseSync(":memory:"),
	plugins: [
		...authPlugins("http://localhost:5173", {
			needsChoice: async () => false,
			chosen: async () => "",
		}),
	],
});
