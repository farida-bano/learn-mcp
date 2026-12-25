import { exports } from "cloudflare:workers";
import { expect, it } from "vite-plus/test";

interface ToolResponse {
	result?: {
		isError?: boolean;
		structuredContent?: {
			note?: { id: string; title: string };
			error?: { code: string };
		};
	};
}

async function callTool(name: string, args: Record<string, unknown>) {
	const response = await exports.default.fetch(
		new Request("https://example.com/mcp", {
			method: "POST",
			headers: {
				Accept: "application/json, text/event-stream",
				"Content-Type": "application/json",
				"MCP-Protocol-Version": "2026-07-28",
				"Mcp-Method": "tools/call",
				"Mcp-Name": name,
			},
			body: JSON.stringify({
				jsonrpc: "2.0",
				id: 1,
				method: "tools/call",
				params: {
					name,
					arguments: args,
					_meta: {
						"io.modelcontextprotocol/protocolVersion": "2026-07-28",
						"io.modelcontextprotocol/clientCapabilities": {},
					},
				},
			}),
		}),
	);

	expect(response.status).toBe(200);
	return ((await response.json()) as ToolResponse).result;
}

it("creates, reads and deletes a note", async () => {
	const created = await callTool("create_note", { title: "Test", content: "Hello" });
	const id = created?.structuredContent?.note?.id;
	expect(id).toBeDefined();

	const read = await callTool("get_note", { note_id: id });
	expect(read?.structuredContent?.note?.title).toBe("Test");

	const deleted = await callTool("delete_note", { note_id: id });
	expect(deleted?.isError).toBeFalsy();

	const missing = await callTool("get_note", { note_id: id });
	expect(missing?.isError).toBe(true);
	expect(missing?.structuredContent?.error?.code).toBe("NOTE_NOT_FOUND");
});
