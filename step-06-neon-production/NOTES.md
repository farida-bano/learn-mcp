Live URL: https://learn-mcp-step-06.bano32086.workers.dev/mcp

# Step 06: which check catches which bug

The tests run on a throwaway local Postgres (`npm test`), so plant bugs there, never on Neon.
Status: all three planted on 2026-12-26 and caught; see "Seen". To repeat one, plant one bug
at a time and remove it before the next.

| Planted bug | How to plant it | What should fail | Seen |
|---|---|---|---|
| 1. WITH CHECK (true) | Add `db/migrations/007_planted.sql`: `ALTER POLICY tenant_isolation ON public.orders WITH CHECK (true);` | Matrix: "cannot write a row for B" on public.orders | Caught 2026-12-26: 1 failed, 54 passed (duplicate key instead of a row-level security refusal) |
| 2. Query outside forTenant | In `list-orders.ts`, run the query on a plain `pg` Client on `env.HYPERDRIVE.connectionString` | "list_orders shows A's orders only" (connector): no orders | Caught 2026-12-26: 1 failed, 54 passed (0 orders instead of 20). Also 10 "socket closed" errors, as the planted client had no error listener |
| 3. No org_id filter | In `questions.ts`, change `WHERE o.org_id = $1` to `WHERE $1::text IS NOT NULL` | Query check (owner): B's rows appear. The connector run still passes | Caught 2026-12-26: 10 failed, 45 passed. All failures in the owner run, every connector test passed |

- The matrix cannot catch bug 3 because row-level security still hides B's rows.
- The query check works because the owner skips row-level security, so only the queries'
  own `org_id` filters are left. It covers only the queries and inputs the tests run.
- Never run `npm run migrate` against Neon while `007_planted.sql` exists.
- Not covered: the MCP tool registration around these functions, and `list_company_members` (D1).

## Reflection

- Seekha: har company ka data alag rakhna (row-level security), aur planted bugs se check karna ke test waqai pakarta hai.
- Mushkil: passwords, ghalat branch wali string, ya `0` aur `O` wali company id.
- Aage: step 07 mein multi-tenancy, ya kuch aur jo mujhe dilchasp lage.
