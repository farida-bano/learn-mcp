# Step 01 notes

## Run locally

From this folder, install dependencies once and start the local Worker:

```bash
npm install
npm run dev
```

`cf dev` prints the local address. Use its `/mcp` endpoint (normally `http://localhost:8787/mcp`) in the MCP Inspector to list and call the tools before deploying.

## Test

Run the Worker test suite:

```bash
npm test
```

For a type check and generated Cloudflare Worker types, run:

```bash
npm run typecheck
```

## Deploy

Sign in to the intended Cloudflare account, then deploy:

```bash
npx cf auth login
npm run deploy
```

The deploy output gives the public Worker URL. Add `/mcp` to that URL when connecting the server in Claude or ChatGPT, then use the MCP Inspector or a client to call `greet` and `get_time`.

Do not commit `.dev.vars`, `.env` files, tokens, or other secrets.
