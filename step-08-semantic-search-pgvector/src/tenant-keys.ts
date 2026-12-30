// Names that always carry the company, so two companies can never share one.
const encode = (part: string) => {
	if (!part) throw new Error("A tenant key part is empty");
	// ":" is the separator, and encodeURIComponent escapes it.
	return encodeURIComponent(part);
};

export const tenantKey = (ctx: { orgId: string }, ...parts: string[]) =>
	["org", ctx.orgId, ...parts].map(encode).join(":");

export const tenantObjectName = (ctx: { orgId: string }) => tenantKey(ctx);

// For queue messages, Workflow params, tasks and events sent later.
export type TenantEnvelope = { orgId: string; userId: string; requestId: string };

export const tenantEnvelope = (ctx: TenantEnvelope): TenantEnvelope => ({
	orgId: ctx.orgId,
	userId: ctx.userId,
	requestId: ctx.requestId,
});
