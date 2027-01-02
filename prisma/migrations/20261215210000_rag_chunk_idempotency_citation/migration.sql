-- RAG 3ª frente: unicidade de chunk, idempotência por tenant e FTS indexado.
-- Dedupe defensivo antes do índice único: mantém o menor id por (documentId, chunkIndex).
DELETE FROM "DocumentChunk" duplicate
USING "DocumentChunk" kept
WHERE duplicate."documentId" = kept."documentId"
  AND duplicate."chunkIndex" = kept."chunkIndex"
  AND duplicate."id" > kept."id";

CREATE UNIQUE INDEX IF NOT EXISTS "DocumentChunk_documentId_chunkIndex_key"
  ON "DocumentChunk" ("documentId", "chunkIndex");

-- Retry de ingestão com a mesma chave no mesmo tenant não cria segundo documento.
CREATE UNIQUE INDEX IF NOT EXISTS "Document_organizationId_idempotencyKey_key"
  ON "Document" ("organizationId", (("metadata" ->> 'idempotencyKey')))
  WHERE "metadata" ->> 'idempotencyKey' IS NOT NULL;

-- FTS português sem recalcular to_tsvector por linha a cada busca.
-- Título fica fora deste índice porque vive em Document; a query continua correta e o
-- índice acelera o conteúdo, que é o lado grande da junção.
CREATE INDEX IF NOT EXISTS "DocumentChunk_content_fts_pt_idx"
  ON "DocumentChunk"
  USING GIN (to_tsvector('portuguese', "content"));
