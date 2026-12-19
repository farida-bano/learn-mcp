import { exports } from "cloudflare:workers";
import { expect, it } from "vite-plus/test";

interface JsonRpcResponse {
	result?: {
		content?: Array<{ type: string; text?: string }>;
	};
}

it("keeps concurrent greet tool calls isolated", async () => {
	const names = Array.from({ length: 20 }, (_, index) => `Person ${index + 1}`);

	const responses = await Promise.all(
		names.map(async (name, index) => {
			const response = await exports.default.fetch(
				new Request("https://example.com/mcp", {
					method: "POST",
					headers: {
						Accept: "application/json, text/event-stream",
						"Content-Type": "application/json",
						"MCP-Protocol-Version": "2026-07-28",
						"Mcp-Method": "tools/call",
						"Mcp-Name": "greet",
					},
					body: JSON.stringify({
						jsonrpc: "2.0",
						id: index + 1,
						method: "tools/call",
						params: {
							name: "greet",
							arguments: { name },
							_meta: {
								"io.modelcontextprotocol/protocolVersion": "2026-07-28",
								"io.modelcontextprotocol/clientCapabilities": {},
							},
						},
					}),
				}),
			);

			expect(response.status).toBe(200);
			return (await response.json()) as JsonRpcResponse;
		}),
	);

	responses.forEach((response, index) => {
		expect(response.result?.content).toEqual([
			{
				type: "text",
				text: `Hello, ${names[index]}! It is lovely to meet you.`,
			},
		]);
	});
});
