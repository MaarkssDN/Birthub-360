-- Migration: 20261217010000_feature_flag_rollout_percentage_check
-- RES-050 (G4 delta Felipe 124, correção 4): constraint de banco 0–100 em rolloutPercentage.
-- A validação de catálogo/boot continua; o CHECK é a última linha contra escrita direta.
-- NULL continua válido (sem rollout). ROLLBACK manual:
--   ALTER TABLE "FeatureFlag" DROP CONSTRAINT "FeatureFlag_rolloutPercentage_range";

ALTER TABLE "FeatureFlag"
  ADD CONSTRAINT "FeatureFlag_rolloutPercentage_range"
  CHECK ("rolloutPercentage" IS NULL OR ("rolloutPercentage" >= 0 AND "rolloutPercentage" <= 100));
