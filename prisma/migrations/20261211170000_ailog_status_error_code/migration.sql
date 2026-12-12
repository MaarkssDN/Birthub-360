-- Item 17 (Mapa da Plataforma): AILog passa a registrar sucesso/erro.
-- Linhas legadas só eram gravadas em chamadas concluídas/bloqueadas por guardrail,
-- por isso o backfill 'success'. errorCode é categoria sanitizada, sem mensagem/PII.
ALTER TABLE "AILog" ADD COLUMN "status" TEXT NOT NULL DEFAULT 'success';
ALTER TABLE "AILog" ADD COLUMN "errorCode" TEXT;
ALTER TABLE "AILog" ADD CONSTRAINT "AILog_status_check" CHECK ("status" IN ('success', 'error'));
CREATE INDEX "AILog_organizationId_status_createdAt_idx" ON "AILog"("organizationId", "status", "createdAt");
-- ROLLBACK: DROP INDEX "AILog_organizationId_status_createdAt_idx";
-- ALTER TABLE "AILog" DROP CONSTRAINT "AILog_status_check";
-- ALTER TABLE "AILog" DROP COLUMN "errorCode"; ALTER TABLE "AILog" DROP COLUMN "status";
