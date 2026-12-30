import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { forTenant } from "../db";
import { ok, safe } from "../result";
import type { UserScope } from "../scope";

// Table structure only, no company data.
const SCHEMA_SQL = `
	SELECT n.nspname || '.' || c.relname AS "table",
		(SELECT json_agg(json_build_object('name', a.attname,
				'type', format_type(a.atttypid, a.atttypmod), 'nullable', NOT a.attnotnull)
				ORDER BY a.attnum)
			FROM pg_attribute a
			WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped) AS columns,
		coalesce((SELECT json_agg(pg_get_constraintdef(k.oid) ORDER BY k.contype DESC, k.conname)
			FROM pg_constraint k
			WHERE k.conrelid = c.oid AND k.contype IN ('p', 'f', 'u')), '[]'::json) AS keys
	FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
	WHERE (n.nspname, c.relname) IN (('public', 'customers'), ('public', 'categories'),
		('public', 'products'), ('public', 'orders'), ('public', 'order_items'),
		('staging', 'flat_sales'))
	ORDER BY 1`;

export function describeSchema(server: McpServer, scope: UserScope) {
	server.registerTool(
		"describe_schema",
		{
			description:
				"List the sales database's tables, columns and keys. Use this when the user asks how the data is organised, what is stored, or how tables connect. staging.flat_sales is the old spreadsheet; the public tables are the current design. It returns no sales figures.",
			inputSchema: z.strictObject({}),
			outputSchema: z.object({
				tables: z.array(
					z.object({
						table: z.string(),
						columns: z.array(
							z.object({ name: z.string(), type: z.string(), nullable: z.boolean() }),
						),
						keys: z.array(z.string()),
					}),
				),
			}),
			annotations: { readOnlyHint: true },
		},
		async () =>
			safe(async () => {
				const { rows } = await forTenant(scope, (db) => db.query(SCHEMA_SQL));
				return ok(`${rows.length} tables.`, { tables: rows });
			}),
	);
}
