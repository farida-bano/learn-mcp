// Built only from the verified token and the membership table, never from tool arguments.
export type UserScope = {
	orgId: string;
	userId: string;
	role: string;
};
