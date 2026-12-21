-- Migration: 20261213201800_routing_weights_vacation
-- Demanda: pesos/férias do roteamento de leads (Dante 47, Fatia 2 elegibilidade/peso);
--          decisões Ravi 40 em 2026-12-13: campo routingActive, config quente em
--          Organization (score 75 / peso >= 3), férias [início, fim) em UTC.
-- Autoria: frente Pietro 11/Vera 12 (schema+migration), despacho Astra 00 20:16 -03.
-- Classificação (docs/security/runbooks/MIGRATION_ROLLBACK.md): ADITIVA — só ADD COLUMN
--          com default constante ou nullable + CHECK constraints. Nenhuma linha existente
--          é lida, alterada ou removida; sem backfill (não há fonte de pesos/férias hoje —
--          os defaults SÃO a semântica atual: peso 1 p/ todos = rodízio atual,
--          routingActive=true = pool atual, férias null = sem período registrado).
--          Explicitamente NÃO derivar férias/ativo de lockedUntil (bloqueio de login e
--          férias são semânticas distintas).
--
-- Segurança / B-05 (prisma/migrations/MIGRATION_ZERO_DOWNTIME_CHECKLIST.md):
--   * Defaults CONSTANTES (true, 1, 75, 3): no PostgreSQL 11+ o ADD COLUMN é
--     metadata-only, sem reescrita de tabela e sem lock prolongado. Colunas de férias
--     nullable sem default, idem. Sem índice novo (pool filtra por organizationId, que
--     já tem índice) — sem discussão CONCURRENTLY.
--   * CHECKs validam varrendo "user"/"Organization" sob lock breve; tabelas pequenas e
--     sem banco de produção hoje. Fora da faixa é erro observável, nunca clamp.
--   * Prisma não modela CHECK no schema.prisma: os CHECKs abaixo são divergência
--     intencional conhecida schema×migration. Se verify:migration-drift acusar, é esta
--     divergência — não remover os CHECKs para "passar no drift".
--   * RLS: colunas novas herdam as policies existentes das tabelas; nenhuma policy é
--     tocada. Nenhuma consulta nova sem tenant é criada por esta migration.
--   * Compatível N/N-1: o código anterior não referencia as colunas novas; o código novo
--     exige a migration aplicada antes de ler os campos.
--
-- ROLLBACK: (manual, só se necessário)
--   ALTER TABLE "Organization" DROP CONSTRAINT IF EXISTS "Organization_routingHotScoreThreshold_check";
--   ALTER TABLE "Organization" DROP CONSTRAINT IF EXISTS "Organization_routingHotWeightThreshold_check";
--   ALTER TABLE "user" DROP CONSTRAINT IF EXISTS "user_performanceWeight_check";
--   ALTER TABLE "user" DROP CONSTRAINT IF EXISTS "user_vacation_period_check";
--   ALTER TABLE "Organization" DROP COLUMN IF EXISTS "routingHotScoreThreshold", DROP COLUMN IF EXISTS "routingHotWeightThreshold";
--   ALTER TABLE "user" DROP COLUMN IF EXISTS "routingActive", DROP COLUMN IF EXISTS "performanceWeight", DROP COLUMN IF EXISTS "vacationStartsAt", DROP COLUMN IF EXISTS "vacationEndsAt";
--   ATENÇÃO: seguro sem perda antes de ADMIN/GESTOR gravar pesos/férias reais (ficha C2);
--   depois disso o DROP apaga essa configuração — exportar os valores antes ou tratar
--   como irreversível na prática. Reverter o schema.prisma junto.

SET lock_timeout = '3s';

-- AlterTable
ALTER TABLE "user"
  ADD COLUMN IF NOT EXISTS "routingActive" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "performanceWeight" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS "vacationStartsAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "vacationEndsAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Organization"
  ADD COLUMN IF NOT EXISTS "routingHotScoreThreshold" INTEGER NOT NULL DEFAULT 75,
  ADD COLUMN IF NOT EXISTS "routingHotWeightThreshold" INTEGER NOT NULL DEFAULT 3;

-- CheckConstraints
ALTER TABLE "user"
  ADD CONSTRAINT "user_performanceWeight_check"
  CHECK ("performanceWeight" BETWEEN 1 AND 5);

ALTER TABLE "user"
  ADD CONSTRAINT "user_vacation_period_check"
  CHECK (
    ("vacationStartsAt" IS NULL AND "vacationEndsAt" IS NULL)
    OR ("vacationStartsAt" IS NOT NULL AND "vacationEndsAt" IS NOT NULL
        AND "vacationStartsAt" < "vacationEndsAt")
  );

ALTER TABLE "Organization"
  ADD CONSTRAINT "Organization_routingHotScoreThreshold_check"
  CHECK ("routingHotScoreThreshold" BETWEEN 0 AND 100);

ALTER TABLE "Organization"
  ADD CONSTRAINT "Organization_routingHotWeightThreshold_check"
  CHECK ("routingHotWeightThreshold" BETWEEN 1 AND 5);
