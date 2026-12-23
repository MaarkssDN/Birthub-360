-- Cora 16 (query tuning/índices) — P1-1/P1-3 do inventário N+1, revalidado
-- na main 1bc90888. Classificação: ADITIVA (só CREATE INDEX IF NOT EXISTS;
-- nenhuma coluna, constraint ou dado alterado). Revisão de schema: Pietro 11;
-- revisão de migration: Vera 12 (via Agente 00, antes do G4).
--
-- Problema: os scanners cross-tenant de Lead não têm organizationId no WHERE,
-- então nenhum índice org-liderado existente serve e a varredura diária caía
-- em Seq Scan sobre a tabela inteira, crescendo com a base.
--
-- Evidência (PostgreSQL 16 sintético local, 200 mil leads / 200 orgs,
-- índices org-liderados atuais replicados; distribuição artificial, não é
-- prova de produção):
--   * Follow-up antes: Seq Scan, 63.334 elegíveis materializados, 177,6 ms,
--     5.601 buffers. Só take/select sem índice novo: Seq Scan + Sort,
--     201,8 ms. Índice (status, lastInteraction, id) parcial: Bitmap sobre
--     os 63 mil elegíveis a cada lote, 126 ms — não resolve a paginação.
--   * Com o parcial de scanner abaixo: Index Scan, lote keyset de 200 em
--     0,31 ms / 203 buffers (1º lote e lote seguinte), índice de ~2,5 MB.
--   * Retenção de landing antes: Seq Scan com parada precoce (1,9 ms no
--     sintético uniforme) mas sem teto quando os elegíveis são raros;
--     com (status, updatedAt) o pior caso fica limitado (cutoff raro:
--     1,16 ms). ~1,5 MB no sintético.
--   * Auto-anonimização por org já usa (organizationId, status, funnel)
--     (0,28 ms no sintético) e não depende destes índices.
--
-- Lock: CREATE INDEX sem CONCURRENTLY (padrão do repo, ver
-- 20261113120000_wave3_hot_path_indexes) segura lock SHARE na tabela durante
-- a construção — leituras seguem, escritas esperam. Em tabela grande de
-- produção, preferir o runbook de índice concorrente manual fora do
-- `migrate deploy` + `prisma migrate resolve` (docs/security/runbooks/
-- MIGRATION_ROLLBACK.md). Produção segue NO-GO; nada aqui foi aplicado fora
-- do PG sintético local.
--
-- ROLLBACK (manual, aditivo): DROP INDEX IF EXISTS "Lead_followup_scan_idx";
-- DROP INDEX IF EXISTS "Lead_status_updatedAt_idx"; e remover os dois
-- @@index correspondentes do schema.prisma. Nenhum dado é perdido.

-- 1) Follow-up WhatsApp (src/features/crm/jobs/followUp.worker.ts):
--    WHERE "deletedAt" IS NULL AND status IN ('Lead Recebido','Qualificação (SDR)')  -- rótulos FÍSICOS do enum (@map), não os nomes Prisma
--      AND "lastInteraction" <= cutoff
--    ORDER BY "lastInteraction", id LIMIT 200 (keyset entre lotes).
--    Acoplamento: mudar o conjunto de status do scanner exige atualizar
--    este predicado, senão o índice deixa de ser usado (sem erro visível).
CREATE INDEX IF NOT EXISTS "Lead_followup_scan_idx"
  ON "Lead"("lastInteraction", "id")
  WHERE "deletedAt" IS NULL
    AND "status" IN ('Lead Recebido', 'Qualificação (SDR)');

-- 2) Retenção de landing (src/features/lgpd/jobs/landingLeadRetention.worker.ts):
--    WHERE source = <landing> AND status = 'Lead Recebido' (rótulo físico)
--      AND "updatedAt" <= cutoff LIMIT 100.
--    Sem filtro de deletedAt na query, por isso índice geral (não parcial).
CREATE INDEX IF NOT EXISTS "Lead_status_updatedAt_idx"
  ON "Lead"("status", "updatedAt");
