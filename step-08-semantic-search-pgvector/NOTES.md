# Step 08 notes: Search by meaning with pgvector

Live server: https://learn-mcp-step-08.bano32086.workers.dev/mcp
Route: FDE Hackathon
Hours: in class ___ · at home 3–4 · total ___
Defence video: https://youtu.be/-EmnhC1IGV0

## What I built and how to run it

The step 7 multi-company sales server can now search by meaning.

- `search_sales_policy` returns up to three policy rules with document and line, or abstains.
- `find_products` finds products by what they are for, and matches product codes exactly.
- `add_policy_document` lets a company admin add or replace a policy.
- Embeddings come from `@cf/baai/bge-m3` (1,024 numbers) and are stored in Neon under forced row-level security.

Run from `step-08-semantic-search-pgvector/`:

```bash
export PATH="/Applications/Postgres.app/Contents/Versions/17/bin:$PATH"
npm test
npm run typecheck
npm run migrate:all       # needs .env.migrate
npm run eval:retrieval    # needs .env.migrate and .env.embed
npm run embed             # also needs both company IDs in .env.embed
```

## Retrieval results (bge-m3)

| Measure | Result |
| --- | --- |
| Expected rule found in the top three | 10/10 |
| Correct abstentions | 2/2 |
| Product codes, meaning only (threshold 0.5) | 2/3 |
| Product codes, with exact code match | 3/3 |
| Policy threshold | 0.55 |
| Product threshold | 0.5 |

CI uses a word-counting test embedder, with minimums of 8/10 found and 2/2 abstentions. It checks the wiring, not the quality of the real model.

## My decisions

- One numbered rule is one passage, so each answer can cite a line.
- Threshold 0.55: at 0.5 the Wi-Fi question was not rejected.
- Added exact product-code matching because meaning search missed `ST26`.
- Company A allows a 15% discount without approval and company B 10% (made-up rules).

## Not done yet

- Sign up the second (enterprise) company.
- Load the full policies for both companies with `npm run embed`.
- `step-08-done` tag and the submission form.

## Tested in ChatGPT (1 January 2027)

- Added a one-rule discount policy with `add_policy_document`.
- `search_sales_policy` answered the 15% question and cited `discounts.md`, line 1. See `chatgpt.png`.
- Problem found: every database call failed with `28P01` (wrong password) in `wrangler tail`. A new Hyperdrive config with a new password fixed it.

## Tested in Claude

- The same account and policy: `search_sales_policy` answered the 15% question. See `claude.png`.

## Index and cost

- `EXPLAIN` with 10 sample passages: Postgres chose a sequential scan (0.27 ms) by itself.
- With sequential scan and sort turned off, it used `policy_passages_embedding_hnsw` (0.14 ms). This shows the index works, not that it is needed yet.
- The index starts to matter with many thousands of rows. It is approximate, so results per company must be checked then.
- Storage: about 4.2 MB per 1,000 passages before indexes; about 10 MB with the index (estimate).
- Workers AI: about 30,000 tokens, or 32 neurons, per 1,000 short passages (estimate; 10,000 neurons a day are free).

## Practice

Practice:

## Reflection

- What I learned: Search by meaning.
- What was hard, and how I got past it: Debugging and database connection were difficult, but I solved problems through practice, research and guidance.
- What I will learn next on my own: I want to learn advanced MCP, AI agents and build useful real-world applications.
