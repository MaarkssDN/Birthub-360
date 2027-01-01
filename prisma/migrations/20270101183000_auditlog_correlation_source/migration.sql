-- Migration: 20270101183000_auditlog_correlation_source
-- Lineage (Ayla 18): AuditLog ganha correlationId (liga a linha ao request/evento/sync que a
-- causou) e source (origem declarada da escrita). Aditiva e zero-downtime: colunas nullable,
-- sem backfill (linhas antigas ficam NULL, nunca inferido), indice composto por tenant.
-- RLS da tabela nao muda (colunas herdam as policies existentes).
-- ROLLBACK manual:
--   DROP INDEX IF EXISTS "AuditLog_tenantId_correlationId_idx";
--   ALTER TABLE "AuditLog" DROP COLUMN IF EXISTS "correlationId";
--   ALTER TABLE "AuditLog" DROP COLUMN IF EXISTS "source";

ALTER TABLE "AuditLog" ADD COLUMN IF NOT EXISTS "correlationId" TEXT;
ALTER TABLE "AuditLog" ADD COLUMN IF NOT EXISTS "source" TEXT;

CREATE INDEX IF NOT EXISTS "AuditLog_tenantId_correlationId_idx"
  ON "AuditLog" ("tenantId", "correlationId");
