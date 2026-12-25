import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { withDb } from "../db";
import { questionNames, sqlFor } from "../questions";
import { ok, safe } from "../result";
import type { UserScope } from "../scope";

export function answerBusinessQuestion(server: McpServer, scope: UserScope) {
	server.registerTool(
		"answer_business_question",
		{
			description:
				"Answer a question about your company's sales (amounts in PKR). Use this for revenue, products, categories, cities, customers or order sizes. Pick the closest question: monthly_revenue, orders_per_month, average_order_value, largest_orders, top_products (10 by revenue), revenue_by_category, revenue_by_city, best_customers (10 by revenue), repeat_customers (more than one order), inactive_customers (no order in the 30 days before the latest one). It cannot run other queries.",
			inputSchema: z.object({ question: z.enum(questionNames) }),
			outputSchema: z.object({
				question: z.string(),
				rows: z.array(z.record(z.string(), z.unknown())),
			}),
			annotations: { readOnlyHint: true },
		},
		async ({ question }) =>
			safe(async () => {
				const { rows } = await withDb((db) =>
					db.query(sqlFor(question, "normalized"), [scope.orgId]),
				);
				return ok(`${question}: ${rows.length} rows.`, { question, rows });
			}),
	);
}
