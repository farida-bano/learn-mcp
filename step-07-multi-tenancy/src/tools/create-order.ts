import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { forTenant, type TenantCtx } from "../db";
import { fail, ok } from "../result";
import type { UserScope } from "../scope";
import { can } from "../tenant";

// Strict: an unknown field, such as a price or a company id, is rejected.
export const createOrderInput = z.strictObject({
	customer_email: z.string().max(200).describe("An existing customer's email"),
	items: z
		.array(
			z.strictObject({
				product: z.string().min(1).max(100).describe("Exact product name"),
				quantity: z.number().int().min(1).max(1000),
			}),
		)
		.min(1)
		.max(20)
		.refine((items) => new Set(items.map((i) => i.product)).size === items.length, {
			message: "Each product may appear once. Combine the quantities.",
		}),
});

// An expected problem the model can fix.
class OrderError extends Error {}

export async function createOrder(ctx: TenantCtx, input: z.infer<typeof createOrderInput>) {
	const { customer_email, items } = input;
	try {
		const order = await forTenant(ctx, async (db) => {
			// order_id has no default: one order at a time per company takes the next number.
			await db.query("SELECT pg_advisory_xact_lock(hashtext('orders:' || $1::text))", [ctx.orgId]);
			const created = await db.query<{ order_id: number }>(
				`INSERT INTO public.orders (org_id, order_id, order_date, customer_id)
				 SELECT c.org_id,
					(SELECT coalesce(max(order_id), 0) + 1 FROM public.orders WHERE org_id = $1),
					CURRENT_DATE, c.customer_id
				 FROM public.customers c WHERE c.org_id = $1 AND c.email = $2
				 RETURNING order_id`,
				[ctx.orgId, customer_email],
			);
			const orderId = created.rows[0]?.order_id;
			if (orderId === undefined) {
				throw new OrderError(`Customer "${customer_email}" was not found.`);
			}

			// The price is copied from products in the database, never sent by the caller.
			const added = await db.query<{ product: string; quantity: number; unit_price: number }>(
				`WITH wanted AS (
					SELECT * FROM unnest($3::text[], $4::int[]) WITH ORDINALITY AS w(name, quantity, line_no)
				), added AS (
					INSERT INTO public.order_items (org_id, order_id, line_no, product_id, unit_price, quantity)
					SELECT p.org_id, $2::int, w.line_no::int, p.product_id, p.unit_price, w.quantity
					FROM wanted w JOIN public.products p ON p.org_id = $1 AND p.name = w.name
					RETURNING line_no, unit_price, quantity
				)
				SELECT w.name AS product, a.quantity, a.unit_price::float8 AS unit_price
				FROM added a JOIN wanted w ON w.line_no = a.line_no ORDER BY a.line_no`,
				[ctx.orgId, orderId, items.map((i) => i.product), items.map((i) => i.quantity)],
			);
			if (added.rows.length !== items.length) {
				const found = new Set(added.rows.map((row) => row.product));
				const missing = items.filter((i) => !found.has(i.product)).map((i) => i.product);
				// Throwing rolls back the order row too.
				throw new OrderError(`Product not found: ${missing.join(", ")}.`);
			}
			const total = added.rows.reduce((sum, r) => sum + Math.round(r.unit_price * 100) * r.quantity, 0);
			return { order_id: orderId, customer_email, total: total / 100, items: added.rows };
		});
		return ok(`Order ${order.order_id} created.`, order);
	} catch (error) {
		if (error instanceof OrderError) {
			return fail("NOT_FOUND", `No order was created. ${error.message}`, "Correct it and call again.");
		}
		console.error("create_order failed:", error instanceof Error ? error.message : "unknown");
		// The connection may have dropped during COMMIT, so do not invite a blind retry.
		return fail(
			"DATABASE_UNAVAILABLE",
			"The order may not have been saved.",
			"Check list_orders before trying again.",
			false,
		);
	}
}

export function registerCreateOrder(server: McpServer, ctx: UserScope) {
	server.registerTool(
		"create_order",
		{
			description:
				"Create one order for an existing customer of your company, dated today, at current product prices. Each call creates a new order, so confirm the customer, products and quantities first and never repeat a successful call.",
			inputSchema: createOrderInput,
			outputSchema: z.object({
				order_id: z.number(),
				customer_email: z.string(),
				total: z.number(),
				items: z.array(z.record(z.string(), z.unknown())),
			}),
			annotations: {
				readOnlyHint: false,
				destructiveHint: false,
				idempotentHint: false,
				openWorldHint: false,
			},
		},
		async (input) =>
			can(ctx, "orders:write")
				? createOrder(ctx, input)
				: fail("FORBIDDEN", "403 Forbidden: your role may not create orders.", "Ask an admin.", false),
	);
}
