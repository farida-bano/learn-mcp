import { classifyHost } from "@better-auth/core/utils/host";

// Fetches a client's metadata document (CIMD). The package's Node transport pins DNS, which
// Workers cannot do. Workers reach only public addresses here (global_fetch_strictly_public,
// no VPC bindings); this adds HTTPS only, no IP literals or local names, and no redirects.
export async function fetchClientMetadataResource(
	input: RequestInfo | URL,
	init?: RequestInit,
): Promise<Response> {
	const request = new Request(input, init);
	const url = new URL(request.url);
	const host = classifyHost(url.hostname);
	if (url.protocol !== "https:" || host.literal !== "fqdn" || host.kind !== "public") {
		throw new TypeError("Client metadata must come from a public HTTPS host name");
	}
	if (request.method !== "GET" && request.method !== "HEAD") {
		throw new TypeError("Client metadata supports only GET and HEAD");
	}
	return fetch(url, {
		method: request.method,
		headers: request.headers,
		signal: init?.signal,
		redirect: "manual",
	});
}
