export function ok(text: string, data: Record<string, unknown>) {
	return {
		content: [{ type: "text" as const, text: `${text}\n${JSON.stringify(data)}` }],
		structuredContent: data,
	};
}

export function fail(code: string, message: string, suggestion: string, recoverable = true) {
	return {
		isError: true,
		content: [{ type: "text" as const, text: `${message} ${suggestion}` }],
		structuredContent: {
			error: { code, message, suggestion, recoverable },
		},
	};
}

export async function safe<T>(run: () => Promise<T>) {
	try {
		return await run();
	} catch (error) {
		console.error("Database error:", error instanceof Error ? error.message : error);
		return fail("DATABASE_UNAVAILABLE", "The sales database failed.", "Try again shortly.");
	}
}
