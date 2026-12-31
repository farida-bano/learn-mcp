-- HNSW indexes for cosine distance (<=>). At this size Postgres reads the few rows
-- directly and ignores them; they start to matter with many thousands of rows.
-- They are approximate, and the company filter is applied to what the index returns,
-- so once they are used, check that each company still gets three passages.
CREATE INDEX policy_passages_embedding_hnsw ON public.policy_passages
	USING hnsw (embedding vector_cosine_ops);

CREATE INDEX products_description_embedding_hnsw ON public.products
	USING hnsw (description_embedding vector_cosine_ops);
