-- Integridade do rastreamento Qdrant: um ponto não pode ser registrado duas vezes
-- para o mesmo tenant. Dedupe defensivo mantém o registro mais antigo.
DELETE FROM "DocumentEmbedding" duplicate
USING "DocumentEmbedding" kept
WHERE duplicate."tenantId" = kept."tenantId"
  AND duplicate."vectorId" = kept."vectorId"
  AND duplicate."id" > kept."id";

CREATE UNIQUE INDEX IF NOT EXISTS "DocumentEmbedding_tenantId_vectorId_key"
  ON "DocumentEmbedding" ("tenantId", "vectorId");
