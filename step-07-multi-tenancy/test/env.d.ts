// Test-only binding: the owner's connection to the throwaway database.
declare namespace Cloudflare {
	interface Env {
		DATABASE_URL: string;
	}
}
