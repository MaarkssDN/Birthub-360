-- Agente 44 (Lola), handoff 21→44 das 2 ops 500 de cadência
-- (POST /cadence/templates/seed-defaults e POST /cadence/playbooks/load-defaults).
--
-- Problema: handleSeedDefaultPlaybooks fazia check-then-create sem trava de
-- banco — duas chamadas concorrentes para a mesma organização passavam pela
-- leitura de existentes e duplicavam os playbooks padrão. A aplicação agora
-- roda em transação e trata P2002 repetindo uma vez (idempotente), mas a
-- garantia final contra a corrida é este índice único PARCIAL, no mesmo
-- padrão de "CadenceRun_leadId_active_unique" (20260816120000): não
-- representável na DSL do Prisma, por isso não aparece em schema.prisma
-- como @@unique, só este SQL manual + comentário no model.
--
-- Escopo cirúrgico: o índice cobre SOMENTE os nomes dos 3 templates padrão
-- (DEFAULT_PLAYBOOK_TEMPLATES em src/features/cadence/domain/cadenceTemplates.ts)
-- em sequências ativas e não deletadas. Sequências criadas pelo usuário com
-- nomes repetidos entre si continuam permitidas; desativar ou soft-deletar
-- um playbook padrão libera o nome para ser carregado de novo. Se um template
-- padrão for renomeado no código, este índice precisa de migration nova com
-- o nome novo.
--
-- Guarda de segurança: se já existirem duplicatas ativas de playbook padrão
-- (criadas pela corrida antes desta correção), a migration falha alto com a
-- contagem em vez de decidir sozinha qual linha desativar/apagar — isso é
-- decisão de negócio, não de schema. Query de diagnóstico, se disparar:
--   SELECT "organizationId", name, array_agg(id) FROM "CadenceSequence"
--   WHERE active = true AND "deletedAt" IS NULL
--     AND name IN ('Outbound Frio Logística', 'Reativação de Perdidos',
--                  'Passagem de Bastão SDR/Closer')
--   GROUP BY "organizationId", name HAVING count(*) > 1;
--
-- Papel da migration (padrão do item 16, Pietro): "CadenceSequence" tem
-- FORCE RLS. Sem BYPASSRLS (ou superusuário) o SELECT da guarda abaixo
-- enxerga 0 linhas de outros tenants, a contagem sai errada e a mensagem
-- amigável não dispara — o CREATE UNIQUE INDEX falharia alto de qualquer
-- forma, mas sem diagnóstico. O papel correto é o migrator
-- (prospector_migrator, BYPASSRLS — ver docs/deploy/db-owner-role-separation.md).
-- Aborta com mensagem clara em vez de contar errado.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_roles
    WHERE rolname = current_user AND (rolbypassrls OR rolsuper)
  ) THEN
    RAISE EXCEPTION
      'Cadence 500 (Agente 44): migration must run as a BYPASSRLS role (prospector_migrator) — current_user % has neither BYPASSRLS nor superuser, and FORCE RLS would hide duplicate rows from the guard.',
      current_user;
  END IF;
END $$;

DO $$
DECLARE
  dup_count integer;
BEGIN
  SELECT count(*) INTO dup_count FROM (
    SELECT "organizationId", name
    FROM "CadenceSequence"
    WHERE active = true
      AND "deletedAt" IS NULL
      AND name IN (
        'Outbound Frio Logística',
        'Reativação de Perdidos',
        'Passagem de Bastão SDR/Closer'
      )
    GROUP BY "organizationId", name
    HAVING count(*) > 1
  ) duplicates;

  IF dup_count > 0 THEN
    RAISE EXCEPTION
      'Cadence 500 (Agente 44): % grupo(s) de playbook padrão duplicado ativo em CadenceSequence (mesma organizationId + nome de template padrão) — resolva manualmente (desativar ou soft-deletar a linha errada) antes de aplicar esta migration. Query de diagnóstico no comentário acima do bloco DO.',
      dup_count;
  END IF;
END $$;

-- Só chega aqui sem duplicata ativa de playbook padrão — o índice passa a
-- impedir novas duplicatas em nível de banco, fechando a corrida do seed.
-- ROLLBACK (migration aditiva; down manual conforme
-- docs/security/runbooks/MIGRATION_ROLLBACK.md):
--   DROP INDEX IF EXISTS "CadenceSequence_org_default_name_active_unique";
--   -- depois: prisma migrate resolve --rolled-back 20261212210000_cadence_default_playbook_unique
CREATE UNIQUE INDEX "CadenceSequence_org_default_name_active_unique"
  ON "CadenceSequence"("organizationId", name)
  WHERE active = true
    AND "deletedAt" IS NULL
    AND name IN (
      'Outbound Frio Logística',
      'Reativação de Perdidos',
      'Passagem de Bastão SDR/Closer'
    );
