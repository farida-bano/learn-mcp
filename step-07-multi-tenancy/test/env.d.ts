// Test-only bindings: the owners' connections to the throwaway databases.
declare namespace Cloudflare {
	interface Env {
		DATABASE_URL: string;
		DATABASE_URL_ENTERPRISE: string;
	}
}
