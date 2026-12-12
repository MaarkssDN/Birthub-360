-- Migration: 20261211230000_dem010_ailog_success_agentmemory_leadid_expand
-- Demanda: DEM-20261211-010 (correção LGPD/tenancy autorizada dentro do freeze) — PR #774.
-- Autoria: escrita pelo Agente 11 (Pietro) no lugar do Agente 12 (Vera), dona de prisma/migrations,
--          a pedido do Marcelo. Especificação: .agents/handoffs/dem-20261211-010/
--          11-para-12-migracao-orgid-ailog-agentmemory.md (migração A, "expand").
-- Classificação (docs/security/runbooks/MIGRATION_ROLLBACK.md): ADITIVA — só ADD COLUMN e
-- CREATE INDEX IF NOT EXISTS. Nenhuma linha existente é apagada ou reescrita.
--
-- Separada da migração de contract (20261211230100_*) por recomendação do parecer do Agente 09
-- (O-2): esta parte é segura sempre e pode entrar sem depender da pré-checagem de órfãos.
--
-- Segurança / B-05 (prisma/migrations/MIGRATION_ZERO_DOWNTIME_CHECKLIST.md):
--   * "AILog"."success" BOOLEAN NOT NULL DEFAULT true: default CONSTANTE (não é DEFAULT dinâmico
--     como now()), então no PostgreSQL 11+ o ADD COLUMN é metadata-only, sem reescrita de tabela.
--     `true` é o valor real das linhas antigas: AILog só registrava chamadas concluídas (falhas não
--     eram gravadas), não é chute. INSERTs existentes que não citam a coluna continuam válidos
--     (inclusive o INSERT raw sem tenant de src/lib/ai/usage-log.ts).
--   * "AILog"."errorCode" e "AgentMemory"."leadId": nullable, sem default → metadata-only.
--     Sem backfill de leadId (não há fonte confiável; o preenchimento vem por escrita nova).
--   * CREATE INDEX (sem CONCURRENTLY, mesmo padrão de 20261113120000_wave3_hot_path_indexes):
--     lock SHARE em "AgentMemory" durante a construção. Se o volume de produção exigir, aplicar
--     manualmente com CONCURRENTLY fora do `migrate deploy` e marcar via `prisma migrate resolve`.
--   * `IF NOT EXISTS` deixa a migration idempotente; `lock_timeout` faz falhar rápido sob lock.
--   * RLS: colunas novas herdam a policy existente da tabela (AILog e AgentMemory já têm
--     ENABLE/FORCE + tenant_isolation_policy); nenhuma policy é tocada aqui.
--   * Compatível N/N-1: o código anterior não referencia as colunas novas.
--
-- ROLLBACK: (manual, só se necessário)
--   DROP INDEX IF EXISTS "AgentMemory_organizationId_leadId_idx";
--   ALTER TABLE "AgentMemory" DROP COLUMN IF EXISTS "leadId";
--   ALTER TABLE "AILog" DROP COLUMN IF EXISTS "errorCode", DROP COLUMN IF EXISTS "success";
--   ATENÇÃO: depois que o código passar a gravar leadId/success/errorCode, o DROP perde esses dados
--   (leadId é o vínculo usado para apagamento LGPD do titular). Reverter o schema junto.

SET lock_timeout = '3s';

-- AlterTable
ALTER TABLE "AILog"
  ADD COLUMN IF NOT EXISTS "errorCode" TEXT,
  ADD COLUMN IF NOT EXISTS "success" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "AgentMemory" ADD COLUMN IF NOT EXISTS "leadId" TEXT;

-- CreateIndex
CREATE INDEX IF NOT EXISTS "AgentMemory_organizationId_leadId_idx" ON "AgentMemory"("organizationId", "leadId");
