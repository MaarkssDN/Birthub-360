-- Migration: 20270101175700_pietro11_hotpath_indexes
-- Editores/donos: 11 Pietro (schema/migration), defeitos 11 Pietro (WhatsAppMessage)
-- e 16 Cora (Lead follow-up, lock cora16-followup-index-20270101).
-- ADITIVA: somente CREATE INDEX IF NOT EXISTS, sem CONCURRENTLY (padrao das
-- migrations de indice deste repo, ex. 20261113120000_wave3_hot_path_indexes;
-- CONCURRENTLY nao roda dentro da transacao do migrate deploy). Rollback manual
-- no fim. Producao NO-GO: merge nao e deploy.
--
-- 1. WhatsAppMessage(organizationId, leadId, receivedAt):
--    dealRiskDetection.loadRecentConversation findMany por lead ordenado por
--    receivedAt desc take 6 (N+1 limitado a 15).
-- 2. WhatsAppMessage(organizationId, direction, receivedAt):
--    findLeadsWithRecentInbound direction='inbound' + receivedAt >= since,
--    orderBy receivedAt desc, distinct leadId, take 15.
-- 3. Lead(organizationId, lastInteraction, id):
--    followUp.worker pagina por cursor OR (lastInteraction,id) orderBy
--    (lastInteraction,id). Indice nao-parcial e sem INCLUDE para ficar
--    representavel no schema Prisma (@@index) sem drift schema x banco;
--    a proposta parcial da Cora (lead_followup_cursor_idx) fica registrada
--    como otimizacao futura se o volume exigir.

-- CreateIndex
CREATE INDEX IF NOT EXISTS "WhatsAppMessage_organizationId_leadId_receivedAt_idx" ON "WhatsAppMessage"("organizationId", "leadId", "receivedAt");
-- CreateIndex
CREATE INDEX IF NOT EXISTS "WhatsAppMessage_organizationId_direction_receivedAt_idx" ON "WhatsAppMessage"("organizationId", "direction", "receivedAt");
-- CreateIndex
CREATE INDEX IF NOT EXISTS "Lead_organizationId_lastInteraction_id_idx" ON "Lead"("organizationId", "lastInteraction", "id");

-- ROLLBACK (manual): DROP INDEX IF EXISTS "WhatsAppMessage_organizationId_leadId_receivedAt_idx";
-- DROP INDEX IF EXISTS "WhatsAppMessage_organizationId_direction_receivedAt_idx";
-- DROP INDEX IF EXISTS "Lead_organizationId_lastInteraction_id_idx";
