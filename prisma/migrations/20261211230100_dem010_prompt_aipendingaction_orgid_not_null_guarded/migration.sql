-- Migration: 20261211230100_dem010_prompt_aipendingaction_orgid_not_null_guarded
-- Demanda: DEM-20261211-010 (correção LGPD/tenancy autorizada dentro do freeze) — PR #774.
-- Autoria: escrita pelo Agente 11 (Pietro) no lugar do Agente 12 (Vera), dona de prisma/migrations,
--          a pedido do Marcelo. Especificação: .agents/handoffs/dem-20261211-010/
--          11-para-12-migracao-orgid-ailog-agentmemory.md (migração B, "contract").
-- Classificação: CONTRACT guardado — "Prompt"."organizationId" e "AIPendingAction"."organizationId"
-- passam a NOT NULL. Nenhuma linha é apagada, reatribuída ou inventada.
--
-- PRÉ-CHECAGEM OBRIGATÓRIA ANTES DO DEPLOY (somente leitura, por quem tem acesso ao banco, com
-- papel dono/BYPASSRLS — sob a RLS atual linhas com organizationId NULL são invisíveis):
--   SELECT count(*) FROM "Prompt"          WHERE "organizationId" IS NULL;
--   SELECT count(*) FROM "AIPendingAction" WHERE "organizationId" IS NULL;
-- Se algum count > 0: NÃO aplicar. Decisão humana (reatribuir a um tenant conhecido ou exportar e
-- expurgar via 15/08, LGPD). Esta migration aborta nesse caso, e o Prisma a marca como falha: os
-- `migrate deploy` seguintes ficam bloqueados até `prisma migrate resolve`. Por isso ela está
-- separada da migração de expand (20261211230000_*), que pode entrar antes sem esse risco.
--
-- Guarda (mesmo padrão da DATA-007, 20260920010000_data007_organizationid_not_null_guarded), em
-- duas camadas:
--   1. Contagem explícita de órfãos com RAISE EXCEPTION. Só enxerga as linhas se o papel da
--      migration ignorar RLS (superuser/BYPASSRLS): as duas tabelas têm FORCE ROW LEVEL SECURITY e
--      policy sem ramo de bypass (20260825120000_scope_rls_bypass_to_bootstrap_allowlist), então
--      para o dono comum da tabela a contagem volta 0 mesmo com órfãos.
--   2. Por isso o SET NOT NULL roda dentro de bloco com EXCEPTION WHEN not_null_violation: a
--      validação do NOT NULL varre a tabela física e NÃO passa pela RLS, então pega o órfão em
--      qualquer papel e reemite o erro com a mensagem de ação abaixo. Postgres já recusaria o NOT
--      NULL sozinho; a guarda só garante a mensagem clara e que nada é "consertado" em silêncio.
-- Sem backfill de propósito: não existe tenant padrão seguro para linha órfã.
--
-- Locks: SET NOT NULL toma ACCESS EXCLUSIVE e varre a tabela (Prompt e AIPendingAction são
-- pequenas: prompts por tenant e ações pendentes de agente). `lock_timeout` faz falhar rápido.
-- FKs (onDelete) e policies não mudam. Idempotente: SET NOT NULL em coluna já NOT NULL é no-op.
--
-- ROLLBACK: (manual, não destrutivo de dados)
--   ALTER TABLE "Prompt"          ALTER COLUMN "organizationId" DROP NOT NULL;
--   ALTER TABLE "AIPendingAction" ALTER COLUMN "organizationId" DROP NOT NULL;
--   Reverter o schema (organizationId String?) junto, senão o client volta a divergir do banco.

SET lock_timeout = '3s';

-- ─────────────────────────────────────────────────────────────────────────────
-- Prompt.organizationId
-- ─────────────────────────────────────────────────────────────────────────────
DO $$
DECLARE
    orphan_count BIGINT;
BEGIN
    SELECT count(*) INTO orphan_count FROM "Prompt" WHERE "organizationId" IS NULL;
    IF orphan_count > 0 THEN
        RAISE EXCEPTION
            'DEM-20261211-010: "Prompt" tem % linha(s) com organizationId NULL. Migration abortada: reatribuir a um tenant real ou exportar e expurgar (LGPD) antes de aplicar o NOT NULL.',
            orphan_count;
    END IF;
END
$$;

DO $$
BEGIN
    ALTER TABLE "Prompt" ALTER COLUMN "organizationId" SET NOT NULL;
EXCEPTION
    WHEN not_null_violation THEN
        RAISE EXCEPTION
            'DEM-20261211-010: "Prompt" tem linha(s) com organizationId NULL (invisíveis à contagem sob FORCE RLS). Migration abortada: rodar a pré-checagem com papel dono/BYPASSRLS e resolver os órfãos antes.'
            USING ERRCODE = 'not_null_violation';
END
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- AIPendingAction.organizationId
-- ─────────────────────────────────────────────────────────────────────────────
DO $$
DECLARE
    orphan_count BIGINT;
BEGIN
    SELECT count(*) INTO orphan_count FROM "AIPendingAction" WHERE "organizationId" IS NULL;
    IF orphan_count > 0 THEN
        RAISE EXCEPTION
            'DEM-20261211-010: "AIPendingAction" tem % linha(s) com organizationId NULL. Migration abortada: reatribuir a um tenant real ou exportar e expurgar (LGPD) antes de aplicar o NOT NULL.',
            orphan_count;
    END IF;
END
$$;

DO $$
BEGIN
    ALTER TABLE "AIPendingAction" ALTER COLUMN "organizationId" SET NOT NULL;
EXCEPTION
    WHEN not_null_violation THEN
        RAISE EXCEPTION
            'DEM-20261211-010: "AIPendingAction" tem linha(s) com organizationId NULL (invisíveis à contagem sob FORCE RLS). Migration abortada: rodar a pré-checagem com papel dono/BYPASSRLS e resolver os órfãos antes.'
            USING ERRCODE = 'not_null_violation';
END
$$;
