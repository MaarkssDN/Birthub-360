-- FIX-PUSH-3-20261215 (Agente 84 — Pia): preferência/opt-out por dispositivo.
-- Expand-only: colunas com default seguro (enabled=true, lock screen genérica).
-- Rollback: ALTER TABLE "PushDeviceToken" DROP COLUMN "showBodyOnLockScreen", DROP COLUMN "enabled";
ALTER TABLE "PushDeviceToken" ADD COLUMN "enabled" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "PushDeviceToken" ADD COLUMN "showBodyOnLockScreen" BOOLEAN NOT NULL DEFAULT false;
