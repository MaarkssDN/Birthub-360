-- scripts/db/purge-expired-data.sql
-- APOSENTADA em FIX-RETENCAO-LGPD-2-20261215 (Olavo 15).
--
-- A função anterior (Contact > 2 anos, WhatsAppMessage > 1 ano) divergia da
-- matriz homologada (docs/lgpd/MATRIZ_RETENCAO.md), não tinha escopo de
-- tenant, limpava só parte dos campos de PII e não era agendada por nenhum
-- job. Executá-la seria expurgo sem prazo validado pelo controlador.
--
-- Retenção vigente roda pelo worker retentionPurge.worker.ts (logs técnicos,
-- kill switch + dry-run) e pelos sweeps de anonimização registrados na
-- matriz. Qualquer prazo novo depende de decisão do controlador (§4 da
-- matriz) — nunca reativar esta função sem essa decisão e revisão G4.
DO $$
BEGIN
  RAISE EXCEPTION 'purge_expired_lgpd_records aposentada: ver docs/lgpd/MATRIZ_RETENCAO.md';
END $$;
