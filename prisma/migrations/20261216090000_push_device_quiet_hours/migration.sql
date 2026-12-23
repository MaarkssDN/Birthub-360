-- LOTE36 FIX-PUSH (Agente 84 — Pia): horário de silêncio por dispositivo.
-- Expand-only, colunas nullable (null = sem silêncio). Rollback: DROP COLUMN x3.
ALTER TABLE "PushDeviceToken" ADD COLUMN "quietStartHour" INTEGER;
ALTER TABLE "PushDeviceToken" ADD COLUMN "quietEndHour" INTEGER;
ALTER TABLE "PushDeviceToken" ADD COLUMN "utcOffsetMinutes" INTEGER;
