import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { forTenant, type TenantCtx } from "../db";
import { questionNames, sqlFor, type Question } from "../questions";
import { ok, safe } from "../result";
import type { UserScope } from "../scope";

// Facts stored more than once, and disagreeing, in the old spreadsheet.
const ANOMALY_SQL = `
	SELECT 'customer has more than one city' AS anomaly, customer_email AS subject,
		string_agg(DISTINCT customer_city, ', ' ORDER BY customer_city) AS found
	FROM staging.flat_sales WHERE org_id = $1
	GROUP BY customer_email HAVING count(DISTINCT customer_city) > 1
	UNION ALL
	SELECT 'several values in one cell', 'order ' || order_id, product_name
	FROM staging.flat_sales WHERE org_id = $1 AND product_name LIKE '%,%'
	ORDER BY 1, 2 LIMIT 50`;

const rows = z.array(z.record(z.string(), z.unknown()));

export function runCompare(ctx: TenantCtx, question: Question) {
	return forTenant(ctx, async (db) => {
		const flat = await db.query(sqlFor(question, "flat"), [ctx.orgId]);
		const normalized = await db.query(sqlFor(question, "normalized"), [ctx.orgId]);
		const anomalies = await db.query(ANOMALY_SQL, [ctx.orgId]);
		return { flat: flat.rows, normalized: normalized.rows, anomalies: anomalies.rows };
	});
}

export function compareDesigns(server: McpServer, scope: UserScope) {
	server.registerTool(
		"compare_designs",
		{
			description:
				"Run one business question on both the old spreadsheet (staging.flat_sales) and the normalized tables, and report the rows that differ plus the spreadsheet's anomalies. Use this when the user asks why old and new figures differ, why a customer had two cities, or what normalization fixed. For an ordinary sales figure use answer_business_question. revenue_by_city and best_customers show the city problem.",
			inputSchema: z.strictObject({ question: z.enum(questionNames) }),
			outputSchema: z.object({
				question: z.string(),
				same: z.boolean(),
				only_in_spreadsheet: rows,
				only_in_normalized: rows,
				anomalies: z.array(
					z.object({ anomaly: z.string(), subject: z.string(), found: z.string() }),
				),
			}),
			annotations: { readOnlyHint: true },
		},
		async ({ question }) =>
			safe(async () => {
				const result = await runCompare(scope, question);
				const missingFrom = (from: object[], other: object[]) => {
					const seen = new Set(other.map((row) => JSON.stringify(row)));
					return from.filter((row) => !seen.has(JSON.stringify(row)));
				};
				const onlyFlat = missingFrom(result.flat, result.normalized);
				const onlyNormalized = missingFrom(result.normalized, result.flat);
				const same = onlyFlat.length === 0 && onlyNormalized.length === 0;
				return ok(`${question}: the two designs ${same ? "agree" : "differ"}.`, {
					question,
					same,
					only_in_spreadsheet: onlyFlat,
					only_in_normalized: onlyNormalized,
					anomalies: result.anomalies,
				});
			}),
	);
}
