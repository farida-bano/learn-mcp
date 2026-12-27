import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { forTenant, type TenantCtx } from "../db";
import { sources } from "../questions";
import { fail, ok, safe } from "../result";

export const listOrdersInput = z.strictObject({
	from: z.iso.date().optional().describe("First order date, inclusive"),
	to: z.iso.date().optional().describe("Last order date, inclusive"),
	customer_email: z.string().max(200).optional(),
	product: z.string().max(100).optional().describe("Exact product name"),
	limit: z.number().int().min(1).max(50).default(20),
	cursor: z.string().max(1000).optional().describe("next_cursor from the previous page"),
});

const cursorShape = z.object({ f: z.string(), d: z.string(), i: z.number().int() });

export async function listOrders(ctx: TenantCtx, input: z.infer<typeof listOrdersInput>) {
	const { from, to, customer_email, product, limit, cursor } = input;
	const filters = JSON.stringify([from, to, customer_email, product]);

	const params: unknown[] = [ctx.orgId];
	const p = (value: unknown) => `$${params.push(value)}`;
	const where = ["true"];
	if (from) where.push(`order_date >= ${p(from)}::date`);
	if (to) where.push(`order_date <= ${p(to)}::date`);
	if (customer_email) where.push(`email = ${p(customer_email)}`);
	// A subquery, so the order's total still covers all of its lines.
	if (product) where.push(`order_id IN (SELECT order_id FROM lines WHERE product = ${p(product)})`);

	if (cursor) {
		let c: z.infer<typeof cursorShape>;
		try {
			c = cursorShape.parse(JSON.parse(decodeURIComponent(atob(cursor))));
		} catch {
			return { error: "Invalid cursor. Call list_orders again without it." };
		}
		if (c.f !== filters) {
			return { error: "The filters changed. Call list_orders again without a cursor." };
		}
		where.push(`(order_date, order_id) < (${p(c.d)}::date, ${p(c.i)}::int)`);
	}

	// One row more than asked for shows whether another page exists.
	const { rows } = await forTenant(ctx, (db) =>
		db.query<{ order_id: number; date: string; customer: string; items: number; total: number }>(
			`WITH lines AS (${sources.normalized})
			 SELECT order_id, to_char(order_date, 'YYYY-MM-DD') AS date, customer,
				count(*)::int AS items, round(sum(unit_price * quantity), 2)::float8 AS total
			 FROM lines WHERE ${where.join(" AND ")}
			 GROUP BY order_id, order_date, customer
			 ORDER BY order_date DESC, order_id DESC
			 LIMIT ${p(limit + 1)}`,
			params,
		),
	);
	const orders = rows.slice(0, limit);
	const last = orders.at(-1);
	const next_cursor =
		rows.length > limit && last
			? btoa(encodeURIComponent(JSON.stringify({ f: filters, d: last.date, i: last.order_id })))
			: null;
	return { orders, next_cursor };
}

export function registerListOrders(server: McpServer, ctx: TenantCtx) {
	server.registerTool(
		"list_orders",
		{
			description:
				"List your company's orders, newest first, one page at a time (amounts in PKR). Filter by date range, customer email or exact product name. To get the next page, pass next_cursor with the same filters.",
			inputSchema: listOrdersInput,
			outputSchema: z.object({
				orders: z.array(z.record(z.string(), z.unknown())),
				next_cursor: z.string().nullable(),
			}),
			annotations: { readOnlyHint: true },
		},
		async (input) =>
			safe(async () => {
				const result = await listOrders(ctx, input);
				if ("error" in result) {
					return fail("BAD_CURSOR", result.error!, "Keep the same filters while paging.");
				}
				const more = result.next_cursor ? " More are available." : "";
				return ok(`${result.orders.length} orders.${more}`, result);
			}),
	);
}
