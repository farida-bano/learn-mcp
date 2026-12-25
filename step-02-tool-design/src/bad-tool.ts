import type { McpServer } from "@modelcontextprotocol/server";
import { env } from "cloudflare:workers";
import { z } from "zod";

export function badTool(server: McpServer) {
  // z.any() jaan boojh kar: loose schema ki misaal. Yeh tool register nahi hota.
  server.registerTool("data", { inputSchema: z.object({ q: z.any() }) },
    async ({ q }) => ({
      content: [{ type: "text" as const, text: String(await env.NOTES.get(q)) }],
    }));
}