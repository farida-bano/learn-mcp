# Tenancy decision record (step 07)

Status: proposed, 27 December 2026. No code has changed yet.

## Comparison

| | Shared schema with RLS | Schema per tenant | Database or Neon project per tenant |
| --- | --- | --- | --- |
| Isolation | Database policy on every row. A forgotten filter still sees one company | Depends on the connection using the right schema | Strongest. Depends on opening the right database |
| Cost per tenant | A few rows | A set of tables; the catalog grows | A database to run; idle Neon projects cost little |
| Migrations | Run once | Run once per tenant | Run once per database, by script |
| Noisy neighbours | Shared compute, needs per-company limits | Shared compute | A project has its own compute. A database inside a shared project does not |
| Backups and restore | A restore rewinds everyone; one company needs a selective recovery | Same database, so much the same | A project per tenant can be restored on its own |
| Compliance | Hard to give one company its own region | Same region for all | A project can be in the region the contract names |

## Decision

- **Most companies: shared schema with row-level security** (tier `shared`). It costs least,
  migrates once, and the database refuses other companies' rows (built in step 06).
- **Enterprise: a dedicated Neon database in its own Neon project** (tier `enterprise`), with its
  own Hyperdrive config (caching off) and the same numbered migrations and policies.
- **Not a schema per tenant:** it multiplies migrations without giving a separate database.
- **Not a branch for the enterprise company:** a branch starts as a copy of its parent, so it
  would hold other companies' rows.

Neon's own guide recommends a project per customer for everyone. We do not follow that for small
companies: this product expects many of them, shared tables need one migration and one Hyperdrive
config, and the Hyperdrive free plan allows only 10 configs.

Move a company to `enterprise` only for a written reason: contract, region, its own backups, or
load that slows others. Moving existing data is not part of this step.

## Where the server touches company data

Based on the step 06 code, which step 07 will copy.

| Place | Data | Tenant context today | Plan for step 07 |
| --- | --- | --- | --- |
| Request entry (`src/index.ts`) | Token `org_id`, role from D1 | Checked on every request | Tenant module returns `{ orgId, userId, role, tier }` once |
| `describe_schema` | Table structure only | `forTenant` | Receives the context; router picks the database |
| `answer_business_question` | Sales rows | `forTenant` and `org_id = $1` | Same, through the router |
| `compare_designs` | Sales and `staging.flat_sales` | `forTenant` and `org_id = $1` | Same, through the router |
| `list_orders` | Orders, customer names, cursor | `forTenant`; cursor holds filters, not the company | Same, through the router |
| `get_sales_summary` | Totals | `forTenant` and `org_id = $1` | Same, through the router |
| `create_order` | Writes orders and items | `forTenant`; lock is per company; any member may call | Same, through the router; decide which roles may write |
| `list_company_members` | D1 member names and emails | Filters by `scope.orgId`; admin only | Receives the context |
| `forTenant` (`src/db.ts`) | All business rows | Sets `app.tenant_id` per transaction | Becomes the tenant router's job; tools do not see the tier |
| Sign-in and company picker (`src/auth.ts`, D1) | Users, members, sessions, OAuth grants | Membership checked when a company is chosen | Unchanged; add the tenants table |
| Resources | None yet | - | Any new one takes the context |
| Prompts | None yet | - | Any new one takes the context |
| KV | Not used yet | - | Company settings under `tenantKey(ctx, "settings")` |
| Logs (`result.ts`, `db.ts`, `create-order.ts`) | Error messages, database errors reduced to a code | No company in the log line | Start each line with `org:<orgId>`; never log row values |
| Scripts (`migrate.ts`, `seed-org.ts`) | Owner connection, which skips RLS on Neon | Seed sets the company and filters by it | Migrate every tenant database; keep owner strings out of the Worker |

No tool takes `org_id` or `user_id` as input, and none will.

## Open items

- Where the `tenants` table lives. Proposal: D1, because the router needs it before it can pick a
  business database. It holds `org_id`, `tier` and the binding name, never a connection string.
- A removed member's token stays signed until it expires; the per-request membership check refuses it.
- Cross-tenant test results: to be added (instruction 7).

## Sources read

- [Neon: multitenancy](https://neon.com/docs/guides/multitenancy)
- [Book 19.7: Shared tables, or a database per company?](https://agentfactory.panaversity.org/building-ai-workers/business-data-and-retrieval/three-ways-to-keep-data-apart/)
- [Book 19.18: How do today's products do this?](https://agentfactory.panaversity.org/building-ai-workers/business-data-and-retrieval/how-todays-tools-realize-it/)
