import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { registerNotesTools } from "./tools";

function createServer(): McpServer {
	const server = new McpServer({ name: "learn-mcp-step-02", version: "1.0.0" });
	registerNotesTools(server);
	return server;
}

// The handler is stateless: createServer runs for every MCP request.
const mcpHandler = createMcpHandler(createServer);

export default {
	fetch(request, env, ctx): Response | Promise<Response> {
		if (new URL(request.url).pathname !== "/mcp") {
			return new Response("Not Found", { status: 404 });
		}
		return mcpHandler(request, env, ctx);
	},
} satisfies ExportedHandler<Env>;