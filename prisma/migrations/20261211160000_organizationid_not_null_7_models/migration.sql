-- Item 16 (Mapa da Plataforma, R12): organizationId NOT NULL em 7 models
-- (Prompt, AgentMemory, AILog, AIPendingAction, Setting, Birthub360CallResult,
-- KnowledgeChunk) + FK estruturada AgentMemory.contactId -> Contact (titular LGPD).
--
-- Regra (decisão registrada no relatório do item 16): backfill SOMENTE onde a
-- organização é derivável de relação pai verificável; se restar qualquer NULL
-- sem origem confiável, a migration ABORTA (RAISE EXCEPTION) — nunca inventa
-- organização para linha órfã, nunca apaga linha para "passar".
-- Mesmo padrão guardado de DATA-007 (20260920010000).
--
-- ROLLBACK: (manual, classificação destrutiva — ver MIGRATION_ROLLBACK.md)
-- ALTER TABLE "Prompt" ALTER COLUMN "organizationId" DROP NOT NULL;
-- ALTER TABLE "AgentMemory" ALTER COLUMN "organizationId" DROP NOT NULL;
-- ALTER TABLE "AILog" ALTER COLUMN "organizationId" DROP NOT NULL;
-- ALTER TABLE "AIPendingAction" ALTER COLUMN "organizationId" DROP NOT NULL;
-- ALTER TABLE "Setting" ALTER COLUMN "organizationId" DROP NOT NULL;
-- ALTER TABLE "Birthub360CallResult" ALTER COLUMN "organizationId" DROP NOT NULL;
-- ALTER TABLE "KnowledgeChunk" ALTER COLUMN "organizationId" DROP NOT NULL;
-- Recriar FKs de AILog/Birthub360CallResult com ON DELETE SET NULL;
-- ALTER TABLE "AgentMemory" DROP CONSTRAINT "AgentMemory_contactId_fkey";
-- Backfills aplicados não são revertidos pelo rollback (são atribuições reais).

-- ─────────────────────────────────────────────────────────────────────────────
-- 0. Papel da migration: as 7 tabelas têm FORCE RLS. Sem BYPASSRLS (ou
--    superusuário) os backfills abaixo enxergam 0 linhas e o preflight
--    subconta órfãos — provado em Postgres descartável na integração 16→17.
--    O papel correto é o migrator (prospector_migrator, BYPASSRLS — ver
--    docs/deploy/db-owner-role-separation.md). Aborta com mensagem clara
--    em vez de contar errado.
-- ─────────────────────────────────────────────────────────────────────────────
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_roles
        WHERE rolname = current_user AND (rolbypassrls OR rolsuper)
    ) THEN
        RAISE EXCEPTION
            'ITEM16/R12: migration must run as a BYPASSRLS role (prospector_migrator) — current_user % has neither BYPASSRLS nor superuser, and FORCE RLS would hide orphan rows from backfill/preflight.',
            current_user;
    END IF;
END
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. Backfills deriváveis (só linhas NULL, só com pai verificável)
-- ─────────────────────────────────────────────────────────────────────────────

-- AgentMemory via contato titular
UPDATE "AgentMemory" am
SET "organizationId" = c."organizationId"
FROM "Contact" c
WHERE am."organizationId" IS NULL AND am."contactId" = c."id";

-- Setting via usuário dono (tabela física "user", @@map no schema)
UPDATE "Setting" s
SET "organizationId" = u."organizationId"
FROM "user" u
WHERE s."organizationId" IS NULL AND s."userId" = u."id";

-- Birthub360CallResult via lead
UPDATE "Birthub360CallResult" r
SET "organizationId" = l."organizationId"
FROM "Lead" l
WHERE r."organizationId" IS NULL AND r."leadId" = l."id";

-- AILog via prompt (só quando o prompt já tem organização)
UPDATE "AILog" a
SET "organizationId" = p."organizationId"
FROM "Prompt" p
WHERE a."organizationId" IS NULL AND a."promptId" = p."id" AND p."organizationId" IS NOT NULL;

-- KnowledgeChunk via metadata, somente se a organização citada existe de verdade
UPDATE "KnowledgeChunk" k
SET "organizationId" = o."id"
FROM "Organization" o
WHERE k."organizationId" IS NULL
  AND k."metadata"->>'organizationId' = o."id";

-- Prompt e AIPendingAction: sem relação pai verificável — nenhum backfill.

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. Preflight: aborta se restar NULL sem origem (contagem por tabela)
-- ─────────────────────────────────────────────────────────────────────────────
DO $$
DECLARE
    orphan_count BIGINT;
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY['Prompt','AgentMemory','AILog','AIPendingAction','Setting','Birthub360CallResult','KnowledgeChunk']
    LOOP
        EXECUTE format('SELECT count(*) FROM %I WHERE "organizationId" IS NULL', tbl) INTO orphan_count;
        IF orphan_count > 0 THEN
            RAISE EXCEPTION
                'ITEM16/R12: % has % row(s) with NULL organizationId after derivable backfills. Aborting — audit and reassign/archive these orphan rows to a real Organization (never invent one) before applying organizationId NOT NULL.',
                tbl, orphan_count;
        END IF;
    END LOOP;
END
$$;

-- AgentMemory.contactId: FK nova exige titular existente e do mesmo tenant.
DO $$
DECLARE
    dangling_count BIGINT;
    cross_tenant_count BIGINT;
BEGIN
    SELECT count(*) INTO dangling_count
    FROM "AgentMemory" am
    LEFT JOIN "Contact" c ON c."id" = am."contactId"
    WHERE am."contactId" IS NOT NULL AND c."id" IS NULL;
    IF dangling_count > 0 THEN
        RAISE EXCEPTION
            'ITEM16/R12: AgentMemory has % row(s) with contactId pointing to a nonexistent Contact. Aborting — resolve the titular link before adding the FK.',
            dangling_count;
    END IF;

    SELECT count(*) INTO cross_tenant_count
    FROM "AgentMemory" am
    JOIN "Contact" c ON c."id" = am."contactId"
    WHERE c."organizationId" <> am."organizationId";
    IF cross_tenant_count > 0 THEN
        RAISE EXCEPTION
            'ITEM16/R12: AgentMemory has % row(s) whose contact belongs to a different organization. Aborting — cross-tenant titular link must be resolved first.',
            cross_tenant_count;
    END IF;
END
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. NOT NULL + FKs (AILog/Birthub360CallResult: SET NULL -> RESTRICT, são
--    histórico/auditoria; demais mantêm CASCADE)
-- ─────────────────────────────────────────────────────────────────────────────
ALTER TABLE "Prompt" ALTER COLUMN "organizationId" SET NOT NULL;
ALTER TABLE "AgentMemory" ALTER COLUMN "organizationId" SET NOT NULL;
ALTER TABLE "AIPendingAction" ALTER COLUMN "organizationId" SET NOT NULL;
ALTER TABLE "Setting" ALTER COLUMN "organizationId" SET NOT NULL;
ALTER TABLE "KnowledgeChunk" ALTER COLUMN "organizationId" SET NOT NULL;

ALTER TABLE "AILog" DROP CONSTRAINT IF EXISTS "AILog_organizationId_fkey";
ALTER TABLE "AILog" ALTER COLUMN "organizationId" SET NOT NULL;
ALTER TABLE "AILog" ADD CONSTRAINT "AILog_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Birthub360CallResult" DROP CONSTRAINT IF EXISTS "Birthub360CallResult_organizationId_fkey";
ALTER TABLE "Birthub360CallResult" ALTER COLUMN "organizationId" SET NOT NULL;
ALTER TABLE "Birthub360CallResult" ADD CONSTRAINT "Birthub360CallResult_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "AgentMemory" ADD CONSTRAINT "AgentMemory_contactId_fkey"
    FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE SET NULL ON UPDATE CASCADE;
