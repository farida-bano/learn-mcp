import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { forTenant, type TenantCtx } from "../db";
import { sources } from "../questions";
import { ok, safe } from "../result";

export const salesSummaryInput = z.strictObject({
	group_by: z.enum(["month", "product", "customer"]),
	from: z.iso.date().optional().describe("First order date, inclusive"),
	to: z.iso.date().optional().describe("Last order date, inclusive"),
});

const MAX_GROUPS = 24;
const groups = {
	month: { label: "to_char(order_date, 'YYYY-MM')", by: "1", order: "label DESC" },
	product: { label: "product", by: "product", order: "revenue DESC, label" },
	// By email too, so two customers with the same name stay apart.
	customer: { label: "customer", by: "customer, email", order: "revenue DESC, label" },
};

export async function salesSummary(ctx: TenantCtx, input: z.infer<typeof salesSummaryInput>) {
	const { group_by, from, to } = input;
	const params: unknown[] = [ctx.orgId];
	const p = (value: unknown) => `$${params.push(value)}`;
	const where = ["true"];
	if (from) where.push(`order_date >= ${p(from)}::date`);
	if (to) where.push(`order_date <= ${p(to)}::date`);
	const g = groups[group_by];

	// The window totals are computed before LIMIT, so they cover every group.
	const { rows } = await forTenant(ctx, (db) =>
		db.query<{ label: string; revenue: number; orders: number; total: number; count: number }>(
			`WITH lines AS (${sources.normalized})
			 SELECT ${g.label} AS label,
				round(sum(unit_price * quantity), 2)::float8 AS revenue,
				count(DISTINCT order_id)::int AS orders,
				round(sum(sum(unit_price * quantity)) OVER (), 2)::float8 AS total,
				count(*) OVER ()::int AS count
			 FROM lines WHERE ${where.join(" AND ")}
			 GROUP BY ${g.by}
			 ORDER BY ${g.order}
			 LIMIT ${MAX_GROUPS}`,
			params,
		),
	);
	return {
		group_by,
		total_revenue: rows[0]?.total ?? 0,
		groups: rows.map(({ label, revenue, orders }) => ({ label, revenue, orders })),
		truncated: (rows[0]?.count ?? 0) > rows.length,
	};
}

export function registerSalesSummary(server: McpServer, ctx: TenantCtx) {
	server.registerTool(
		"get_sales_summary",
		{
			description:
				"Total your company's sales by month, product or customer, optionally within a date range (amounts in PKR). Returns at most 24 groups plus the overall total.",
			inputSchema: salesSummaryInput,
			outputSchema: z.object({
				group_by: z.string(),
				total_revenue: z.number(),
				groups: z.array(z.record(z.string(), z.unknown())),
				truncated: z.boolean(),
			}),
			annotations: { readOnlyHint: true },
		},
		async (input) =>
			safe(async () => {
				const summary = await salesSummary(ctx, input);
				return ok(`${summary.groups.length} groups by ${summary.group_by}.`, summary);
			}),
	);
}
