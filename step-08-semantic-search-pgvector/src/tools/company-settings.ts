import type { McpServer } from "@modelcontextprotocol/server";
import { env } from "cloudflare:workers";
import { z } from "zod";
import { forTenant } from "../db";
import { fail, ok, safe } from "../result";
import type { UserScope } from "../scope";
import { can } from "../tenant";
import { tenantKey } from "../tenant-keys";

type Settings = { currency: string; fiscal_year_start: number; sales_threshold: number };

const DEFAULTS: Settings = { currency: "PKR", fiscal_year_start: 7, sales_threshold: 0 };
const COLUMNS = "currency, fiscal_year_start, sales_threshold::float8 AS sales_threshold";

const settingsShape = z.object({
	currency: z.string(),
	fiscal_year_start: z.number(),
	sales_threshold: z.number(),
});

async function readSettings(scope: UserScope): Promise<Settings> {
	const key = tenantKey(scope, "settings");
	const cached = await env.SETTINGS.get<Settings>(key, "json");
	if (cached) return cached;
	const { rows } = await forTenant(scope, (db) =>
		db.query<Settings>(`SELECT ${COLUMNS} FROM public.company_settings WHERE org_id = $1`, [
			scope.orgId,
		]),
	);
	const settings = rows[0] ?? DEFAULTS;
	// The lifetime limits how long a stale copy can survive a race or a slow delete.
	await env.SETTINGS.put(key, JSON.stringify(settings), { expirationTtl: 300 });
	return settings;
}

export function registerCompanySettings(server: McpServer, scope: UserScope) {
	server.registerTool(
		"get_company_settings",
		{
			description:
				"Your company's currency, the month its fiscal year starts (1 to 12) and its sales threshold.",
			inputSchema: z.strictObject({}),
			outputSchema: settingsShape,
			annotations: { readOnlyHint: true },
		},
		async () => safe(async () => ok("Company settings.", await readSettings(scope))),
	);

	server.registerTool(
		"update_company_settings",
		{
			description:
				"Admin only. Change your company's currency, fiscal year start month or sales threshold. Send only the fields to change.",
			inputSchema: z.strictObject({
				currency: z
					.string()
					.regex(/^[A-Z]{3}$/, "Use a three-letter code such as PKR or USD")
					.optional(),
				fiscal_year_start: z.number().int().min(1).max(12).optional(),
				sales_threshold: z.number().min(0).max(999_999_999_999).optional(),
			}),
			outputSchema: settingsShape,
			annotations: {
				readOnlyHint: false,
				destructiveHint: true, // replaces the old values
				idempotentHint: true,
				openWorldHint: false,
			},
		},
		async ({ currency, fiscal_year_start, sales_threshold }) => {
			if (!can(scope, "settings:write")) {
				return fail(
					"FORBIDDEN",
					"403 Forbidden: only a company admin can change settings.",
					"Ask an admin of your company.",
					false,
				);
			}
			if (currency === undefined && fiscal_year_start === undefined && sales_threshold === undefined) {
				return fail("NOTHING_TO_CHANGE", "No setting was given.", "Send at least one field.");
			}
			return safe(async () => {
				const { rows } = await forTenant(scope, (db) =>
					db.query<Settings>(
						`INSERT INTO public.company_settings AS s
							(org_id, currency, fiscal_year_start, sales_threshold)
						 VALUES ($1, coalesce($2, 'PKR'), coalesce($3::int, 7), coalesce($4::numeric, 0))
						 ON CONFLICT (org_id) DO UPDATE SET
							currency = coalesce($2, s.currency),
							fiscal_year_start = coalesce($3::int, s.fiscal_year_start),
							sales_threshold = coalesce($4::numeric, s.sales_threshold),
							updated_at = now()
						 RETURNING ${COLUMNS}`,
						[scope.orgId, currency ?? null, fiscal_year_start ?? null, sales_threshold ?? null],
					),
				);
				// After the commit, so the next read fetches the new row.
				await env.SETTINGS.delete(tenantKey(scope, "settings"));
				return ok("Settings saved.", rows[0]!);
			});
		},
	);
}
