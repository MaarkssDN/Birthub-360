-- Dedup CRM fatia 1b passo 2 (Vera 12 migração; Jade 48 executor, Pietro 11
-- schema 229ec833, Nilo 13 RLS) — journal de merge, relações movidas, alias
-- externo, ignore por fingerprint e índice cego E.164 em Contact.
--
-- ADITIVA: 2 enums novos, 4 tabelas novas, 2 colunas nullable em Contact.
-- Nenhuma coluna existente tocada, nenhum DML/backfill embutido (backfill
-- E.164 é script auditado scripts/backfill-contact-phone-e164-index.ts).
-- Índices de Contact sem CONCURRENTLY: colunas novas nascem NULL, construção
-- sobre valores nulos é barata; lock SHARE breve. Sem banco de produção hoje
-- (correção Marcelo 2026-12-12); se um dia houver Contact grande, runbook de
-- índice concorrente manual fora do migrate deploy.
--
-- RLS: ENABLE+FORCE + tenant_isolation_policy nas 4 tabelas, padrão
-- 20261208120000_prompt_experiment. Journal com FK de organização RESTRICT
-- (trilha de auditoria não some em cascata); filhas com FK composta
-- (journalId, organizationId) — relação de outro tenant é impossível.
-- survivorId/duplicateId sem FK de propósito: journal sobrevive a delete.
--
-- ROLLBACK (manual, aditivo; só se nenhum journal precisar ser preservado):
--   DROP TABLE "DedupIgnore"; DROP TABLE "DedupExternalAlias";
--   DROP TABLE "DedupMovedRelation"; DROP TABLE "DedupMergeJournal";
--   DROP TYPE "DedupJournalStatus"; DROP TYPE "DedupEntityType";
--   DROP INDEX "Contact_org_phone_e164_idx";
--   DROP INDEX "Contact_org_whatsapp_e164_idx";
--   ALTER TABLE "Contact" DROP COLUMN "phoneE164Index",
--     DROP COLUMN "whatsappE164Index";
-- e remover os modelos/colunas correspondentes do schema.prisma.

-- CreateEnum
CREATE TYPE "DedupEntityType" AS ENUM ('CONTACT', 'LEAD', 'COMPANY');

-- CreateEnum
CREATE TYPE "DedupJournalStatus" AS ENUM ('PLANNED', 'EXECUTING', 'EXECUTED', 'REVERTED', 'REVERT_CONFLICT', 'FAILED', 'EXPIRED');

-- AlterTable
ALTER TABLE "Contact" ADD COLUMN "phoneE164Index" TEXT,
ADD COLUMN "whatsappE164Index" TEXT;

-- CreateTable
CREATE TABLE "DedupMergeJournal" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "entityType" "DedupEntityType" NOT NULL,
    "survivorId" TEXT NOT NULL,
    "duplicateId" TEXT NOT NULL,
    "planHash" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "status" "DedupJournalStatus" NOT NULL DEFAULT 'PLANNED',
    "currentStep" TEXT,
    "actorId" TEXT,
    "tier" TEXT,
    "reasons" TEXT[],
    "conflicts" TEXT[],
    "survivorBeforeEnc" TEXT,
    "duplicateBeforeEnc" TEXT,
    "survivorAfterEnc" TEXT,
    "absorbedExternalIds" TEXT[],
    "errorCode" TEXT,
    "errorMessage" TEXT,
    "executedAt" TIMESTAMP(3),
    "revertedAt" TIMESTAMP(3),
    "revertExpiresAt" TIMESTAMP(3),
    "snapshotPurgedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DedupMergeJournal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DedupMovedRelation" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "journalId" TEXT NOT NULL,
    "relationType" TEXT NOT NULL,
    "relationId" TEXT NOT NULL,
    "fromId" TEXT NOT NULL,
    "toId" TEXT NOT NULL,
    "movedAt" TIMESTAMP(3),
    "revertedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DedupMovedRelation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DedupExternalAlias" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "entityType" "DedupEntityType" NOT NULL,
    "source" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "survivorId" TEXT NOT NULL,
    "journalId" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DedupExternalAlias_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DedupIgnore" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "entityType" "DedupEntityType" NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "memberIds" TEXT[],
    "strongKeys" TEXT[],
    "reason" TEXT,
    "actorId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DedupIgnore_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Contact_org_phone_e164_idx" ON "Contact"("organizationId", "phoneE164Index");

-- CreateIndex
CREATE INDEX "Contact_org_whatsapp_e164_idx" ON "Contact"("organizationId", "whatsappE164Index");

-- CreateIndex
CREATE INDEX "DedupJournal_org_status_created_idx" ON "DedupMergeJournal"("organizationId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "DedupJournal_org_entity_survivor_idx" ON "DedupMergeJournal"("organizationId", "entityType", "survivorId");

-- CreateIndex
CREATE INDEX "DedupJournal_org_entity_duplicate_idx" ON "DedupMergeJournal"("organizationId", "entityType", "duplicateId");

-- CreateIndex
CREATE INDEX "DedupJournal_status_revert_expires_idx" ON "DedupMergeJournal"("status", "revertExpiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "DedupJournal_org_idempotency_key" ON "DedupMergeJournal"("organizationId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "DedupJournal_id_org_key" ON "DedupMergeJournal"("id", "organizationId");

-- CreateIndex
CREATE INDEX "DedupMoved_org_type_relation_idx" ON "DedupMovedRelation"("organizationId", "relationType", "relationId");

-- CreateIndex
CREATE UNIQUE INDEX "DedupMoved_journal_type_relation_key" ON "DedupMovedRelation"("journalId", "relationType", "relationId");

-- CreateIndex
CREATE INDEX "DedupAlias_org_survivor_idx" ON "DedupExternalAlias"("organizationId", "survivorId");

-- CreateIndex
CREATE UNIQUE INDEX "DedupAlias_org_entity_source_ext_key" ON "DedupExternalAlias"("organizationId", "entityType", "source", "externalId");

-- CreateIndex
CREATE INDEX "DedupIgnore_org_entity_idx" ON "DedupIgnore"("organizationId", "entityType");

-- CreateIndex
CREATE UNIQUE INDEX "DedupIgnore_org_entity_fingerprint_key" ON "DedupIgnore"("organizationId", "entityType", "fingerprint");

-- AddForeignKey
ALTER TABLE "DedupMergeJournal" ADD CONSTRAINT "DedupMergeJournal_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DedupMovedRelation" ADD CONSTRAINT "DedupMovedRelation_journalId_organizationId_fkey" FOREIGN KEY ("journalId", "organizationId") REFERENCES "DedupMergeJournal"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DedupExternalAlias" ADD CONSTRAINT "DedupExternalAlias_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DedupExternalAlias" ADD CONSTRAINT "DedupExternalAlias_journalId_organizationId_fkey" FOREIGN KEY ("journalId", "organizationId") REFERENCES "DedupMergeJournal"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DedupIgnore" ADD CONSTRAINT "DedupIgnore_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- RLS (Nilo 13): ENABLE+FORCE + tenant_isolation_policy, padrão prompt_experiment.
ALTER TABLE "DedupMergeJournal" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "DedupMergeJournal" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_policy ON "DedupMergeJournal" FOR ALL
USING (
    current_setting('app.current_tenant_id', TRUE) = "organizationId"
    OR current_setting('app.bypass_rls', TRUE) = 'on'
);

ALTER TABLE "DedupMovedRelation" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "DedupMovedRelation" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_policy ON "DedupMovedRelation" FOR ALL
USING (
    current_setting('app.current_tenant_id', TRUE) = "organizationId"
    OR current_setting('app.bypass_rls', TRUE) = 'on'
);

ALTER TABLE "DedupExternalAlias" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "DedupExternalAlias" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_policy ON "DedupExternalAlias" FOR ALL
USING (
    current_setting('app.current_tenant_id', TRUE) = "organizationId"
    OR current_setting('app.bypass_rls', TRUE) = 'on'
);

ALTER TABLE "DedupIgnore" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "DedupIgnore" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_policy ON "DedupIgnore" FOR ALL
USING (
    current_setting('app.current_tenant_id', TRUE) = "organizationId"
    OR current_setting('app.bypass_rls', TRUE) = 'on'
);
