// Plain pages for sign-in, company choice and consent. `oauth_query` is the signed query
// Better Auth put in the page address; sending it back resumes the OAuth flow.
const shared = `
const query = location.search.slice(1);
const oauth = new URLSearchParams(query).has("sig") ? query : undefined;
const $ = (id) => document.getElementById(id);
async function api(path, body) {
	const response = await fetch("/api/auth" + path, body === undefined ? undefined : {
		method: "POST",
		headers: { "content-type": "application/json", accept: "application/json" },
		body: JSON.stringify({ ...body, oauth_query: oauth }),
	});
	const data = await response.json().catch(() => ({}));
	if (!response.ok) $("message").textContent = data.message || data.error_description || "Request failed";
	return response.ok ? data : null;
}
const follow = (data) => {
	const next = data && (data.url || data.redirect_uri);
	if (next) location.href = next;
	return !!next;
};
`;

const pages: Record<string, { title: string; body: string; script: string }> = {
	"/invitations": {
		title: "Your invitations",
		body: `<div id="list"></div><p><a href="/login">Sign in</a> first, then reload this page.</p>`,
		script: `api("/organization/list-user-invitations").then((invitations) => {
	for (const invitation of invitations || []) {
		if (invitation.status !== "pending") continue;
		const button = document.createElement("button");
		button.textContent = "Join " + (invitation.organizationName || "the company") + " as " + invitation.role;
		button.onclick = async () => {
			if (await api("/organization/accept-invitation", { invitationId: invitation.id })) {
				$("message").textContent = "Joined. Reconnect the connector to choose this company.";
				button.remove();
			}
		};
		$("list").append(button);
	}
});`,
	},
	"/login": {
		title: "Sign in",
		body: `<form id="form">
<label>Name (new accounts only)<input id="name" autocomplete="name"></label>
<label>Email<input id="email" type="email" autocomplete="email" required></label>
<label>Password (10 characters or more)<input id="password" type="password" minlength="10" required></label>
<button value="in">Sign in</button> <button value="up">Create account</button></form>`,
		script: `$("form").onsubmit = async (event) => {
	event.preventDefault();
	const email = $("email").value, password = $("password").value;
	const data = event.submitter.value === "up"
		? await api("/sign-up/email", { email, password, name: $("name").value || email })
		: await api("/sign-in/email", { email, password });
	if (data && !follow(data)) $("message").textContent = "You are signed in.";
};`,
	},
	"/select-company": {
		title: "Choose a company",
		body: `<div id="list"></div>`,
		script: `api("/organization/list").then((companies) => {
	for (const company of companies || []) {
		const button = document.createElement("button");
		button.textContent = company.name;
		button.onclick = async () => {
			if (await api("/organization/set-active", { organizationId: company.id })) {
				follow(await api("/oauth2/continue", { postLogin: true }));
			}
		};
		$("list").append(button);
	}
});`,
	},
	"/consent": {
		title: "Allow access",
		body: `<p id="what"></p><button id="yes">Allow</button> <button id="no">Deny</button>`,
		script: `const params = new URLSearchParams(location.search);
$("what").textContent = "Client " + params.get("client_id") + " wants to read and change your company's data. You will be sent back to " + params.get("redirect_uri");
$("yes").onclick = async () => follow(await api("/oauth2/consent", { accept: true }));
$("no").onclick = async () => follow(await api("/oauth2/consent", { accept: false }));`,
	},
};

export function authPage(pathname: string): Response | null {
	const page = pages[pathname];
	if (!page) return null;
	const html = `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>${page.title}</title>
<style>body{font-family:system-ui;max-width:26rem;margin:3rem auto;padding:0 1rem;overflow-wrap:anywhere}
input{display:block;width:100%;margin:.25rem 0 1rem;padding:.5rem}button{padding:.5rem 1rem;margin:.25rem 0}</style>
<h1>${page.title}</h1>${page.body}<p id="message" role="alert"></p><script>${shared}${page.script}</script></html>`;
	return new Response(html, {
		headers: {
			"content-type": "text/html; charset=utf-8",
			// No framing, so a consent click cannot be hijacked.
			"content-security-policy":
				"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'",
			"cache-control": "no-store",
		},
	});
}
