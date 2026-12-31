I've been learning to build remote MCP servers, one step at a time, in the Panaversity CCDV-F bootcamp.

So far I have deployed 8 servers on Cloudflare Workers, going from a simple "hello world" to a multi-company sales server.

In step 8 I'm adding search by meaning:
• pgvector on Neon, with bge-m3 embeddings
• every company sees only its own data (row-level security)
• answers cite the rule they came from, or say the policy doesn't cover it

On my small test set it found the right rule 10/10 times and correctly declined 2/2 off-topic questions.

What was hard: database branches, a few leaked-then-reset tokens, and Postgres versions on my Mac. I learned more from those than from the code.

I built this with Claude's help. Code: https://github.com/farida-bano/learn-mcp

#MCP #AI #Cloudflare #Postgres #Panaversity
