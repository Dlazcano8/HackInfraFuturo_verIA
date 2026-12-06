CREATE INDEX IF NOT EXISTS "source_chunks_content_fts" ON "source_chunks" USING gin (to_tsvector('spanish', "content"));
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "sources_statement_person" ON "sources" ((metadata->>'personId'));
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "source_chunks_embedding_hnsw" ON "source_chunks" USING hnsw ("embedding" vector_cosine_ops);
