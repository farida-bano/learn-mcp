import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";

function createServer(): McpServer {
	const server = new McpServer({
		name: "learn-mcp-step-01",
		version: "1.0.0",
	});

	server.registerTool(
		"hello",
		{
			description: "Returns a friendly greeting.",
			inputSchema: { name: z.string().optional() },
		},
		async ({ name }) => ({
			content: [{ type: "text", text: `Hello, ${name ?? "World"}!` }],
		}),
	);

	server.registerTool(
		"greet",
		{
			description:
				"Returns a warm, personalized greeting for the required name you provide.",
			inputSchema: {
				name: z
					.string()
					.min(1)
					.describe("The name of the person to greet."),
			},
		},
		async ({ name }) => ({
			content: [{ type: "text", text: `Hello, ${name}! It is lovely to meet you.` }],
		}),
	);

	server.registerTool(
		"get_time",
		{
			description:
				"Returns the current date and time in an optional IANA time zone, or UTC when no time zone is supplied.",
			inputSchema: {
				timezone: z
					.string()
					.optional()
					.describe("An IANA time zone such as America/New_York or Europe/London."),
			},
		},
		async ({ timezone }) => {
			const timeZone = timezone ?? "UTC";

			try {
				const currentTime = new Intl.DateTimeFormat("en-CA", {
					dateStyle: "full",
					timeStyle: "long",
					timeZone,
				}).format(new Date());

				return {
					content: [
						{
							type: "text",
							text: `Current time in ${timeZone}: ${currentTime}`,
						},
					],
				};
			} catch (error) {
				if (error instanceof RangeError) {
					return {
						content: [
							{
								type: "text",
								text: `\"${timeZone}\" is not a valid IANA time zone. Try a value such as \"America/New_York\".`,
							},
						],
						isError: true,
					};
				}

				throw error;
			}
		},
	);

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
} satisfies ExportedHandler;
