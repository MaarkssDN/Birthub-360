-- Migration: 20261212120000_feature_flag_rollout_percentage
-- Agente 27 (Vic) — rollout percentual determinístico por organização (fatia 2A).
--
-- Aditiva e zero-downtime: coluna anulável, sem default e sem backfill. Linhas existentes
-- ficam com NULL = sem rollout, preservando exatamente o comportamento atual (default
-- global `enabled` + override da organização). Código antigo ignora a coluna desconhecida,
-- então rollback de código pode vir antes ou depois desta migração.
-- ROLLBACK (manual, em migração separada se um dia necessário):
--   ALTER TABLE "FeatureFlag" DROP COLUMN "rolloutPercentage";

-- AlterTable FeatureFlag (sem @@map no schema: nome real da tabela é "FeatureFlag")
ALTER TABLE "FeatureFlag" ADD COLUMN IF NOT EXISTS "rolloutPercentage" INTEGER;
