-- LOTE48 FIX-PUSH-MOBILE-9 (Agente 84 — Pia): categorias silenciadas por aparelho.
-- Expand-only. Rollback: ALTER TABLE "PushDeviceToken" DROP COLUMN "disabledKinds";
ALTER TABLE "PushDeviceToken" ADD COLUMN "disabledKinds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
