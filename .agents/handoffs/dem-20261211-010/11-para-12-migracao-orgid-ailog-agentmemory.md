- De: 11 (Pietro)
- Para: 12 (Vera)
- Onda: DEM-20261211-010 (correção autorizada dentro do freeze: LGPD/tenancy)
- Status: em-andamento (migrações A e B escritas pelo 11 no PR #774; falta revisão da 12 e a pré-checagem humana da B)
- Prioridade: bloqueador (deploy sem migração quebra o client gerado, B-05)
- Bloqueador-ref: B-05, B-10, B-13
- Sprint destino: imediato

## Problema
`prisma/schema.prisma` (branch `agente/11-schema-orgid-ailog`, base origin/main) mudou 4 models sem migração:
`Prompt` e `AIPendingAction` passam a ter `organizationId` NOT NULL; `AILog` ganha `success`/`errorCode`;
`AgentMemory` ganha `leadId`. A migração `20261208120000_prompt_experiment` já está em main: a nova
deve ter timestamp POSTERIOR (sugestão `20261211230000_orgid_notnull_ailog_success_agentmemory_lead`).

## Arquivo(s) envolvido(s)
`prisma/schema.prisma` (meu), `prisma/migrations/**` (seu).

## Evidência
Parecer do Agente 09 (Silas) sobre `55e8bad6`: `prisma migrate diff --from-schema <main> --to-schema <PR>`
gera exatamente os 4 `ALTER TABLE` + o `CREATE INDEX` abaixo; BLOQUEADO por falta de migração (B-1/O-1).

## Alteração necessária (SQL esperado — idempotente, expand antes de contract)
Migração A (expand, segura sempre):
```sql
ALTER TABLE "AILog" ADD COLUMN IF NOT EXISTS "success" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "AILog" ADD COLUMN IF NOT EXISTS "errorCode" TEXT;
ALTER TABLE "AgentMemory" ADD COLUMN IF NOT EXISTS "leadId" TEXT;
CREATE INDEX IF NOT EXISTS "AgentMemory_organizationId_leadId_idx" ON "AgentMemory"("organizationId","leadId");
```
`success DEFAULT true` é o valor real das linhas antigas: AILog só registrava chamadas concluídas.
Não há backfill de `leadId` (sem fonte confiável; o preenchimento é por escrita nova, ver handoff 11→70).

Migração B (contract, NOT NULL em `Prompt` e `AIPendingAction`) — mesmo padrão guardado da DATA-007
(`20260920010000_*`): bloco `DO $$` que ABORTA com RAISE EXCEPTION se existir órfão; nunca apagar nem
inventar tenant:
```sql
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "Prompt" WHERE "organizationId" IS NULL) THEN
    RAISE EXCEPTION 'Prompt tem % linha(s) com organizationId NULL; reatribuir ou arquivar antes (LGPD/tenancy)',
      (SELECT count(*) FROM "Prompt" WHERE "organizationId" IS NULL);
  END IF;
  IF EXISTS (SELECT 1 FROM "AIPendingAction" WHERE "organizationId" IS NULL) THEN
    RAISE EXCEPTION 'AIPendingAction tem linha(s) com organizationId NULL; ...';
  END IF;
  ALTER TABLE "Prompt" ALTER COLUMN "organizationId" SET NOT NULL;
  ALTER TABLE "AIPendingAction" ALTER COLUMN "organizationId" SET NOT NULL;
END $$;
```
Pré-checagem recomendada ANTES do deploy (somente leitura, em homologação/produção, por quem tem acesso):
`SELECT count(*) FROM "Prompt" WHERE "organizationId" IS NULL;` e idem `AIPendingAction`.
Se houver órfãos: decisão humana (reatribuir a um tenant conhecido ou exportar+expurgar via 15 Olavo/08 Dora)
— a migração B NÃO deve aplicar até zerar. As FKs `onDelete: Cascade` não mudam. Atenção a RLS: linhas com
organizationId NULL são invisíveis sob a policy atual, logo o count deve rodar com papel dono/bypass.

## Models que NÃO viraram obrigatórios (motivo, evidência no código)
- `AILog`: `src/lib/ai/usage-log.ts` grava `organizationId NULL` de propósito (telemetria interna sem tenant);
  migração `20260813230000_fix_ailog_rls_unattributed_internal_writes` depende disso.
- `Birthub360CallResult`: callback Bland AI não traz tenant; `organizationId` vem de `BIRTHHUB360_TENANT_ID`
  best-effort (`birthhub360.routes.ts:223`), nulo é legítimo e documentado no model.
- `Setting`: `upsertSetting(organizationId: string | null, ...)` + `isGlobal` suportam config global; todos os
  chamadores atuais passam string, mas a assinatura e o unique `[organizationId,userId,key]` ainda admitem NULL.
  Candidato futuro após estreitar a assinatura (Squad 60) e checar produção.
- `AgentMemory`: `agentMemory.store.ts:49-82` ainda tem o ramo residual `organizationId === null` (create com
  null). Só pode virar NOT NULL depois que o 70 remover esse ramo (handoff 11→70).
- `KnowledgeChunk`: tabela legada `@@ignore` (vector), sem escritor em `src/`; `scripts/migrateKnowledge.ts`
  a migra para Document/DocumentChunk. Linhas NULL ficam órfãs/invisíveis sob RLS. Fora do escopo seguro.

## Teste esperado
`npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` sem deriva em
banco efêmero após aplicar A+B; teste do aborto da B com uma linha NULL sintética; `npx tsc --noEmit`.

## Contexto adicional
Nada foi aplicado em banco real. Exclusão mútua §14: você só começa após este handoff (feito).

## Resolução parcial (11, rodada 2 — 12/12/2026)
Atendendo o parecer do 09 (B-1 e O-2), o 11 escreveu as duas migrações no lugar da 12, a pedido do Marcelo,
separadas em expand e contract para a A poder entrar sem depender da pré-checagem:
- `prisma/migrations/20261211230000_dem010_ailog_success_agentmemory_leadid_expand/migration.sql` (A, aditiva).
- `prisma/migrations/20261211230100_dem010_prompt_aipendingaction_orgid_not_null_guarded/migration.sql` (B, contract
  guardado em duas camadas: contagem com `RAISE EXCEPTION` e `SET NOT NULL` dentro de bloco que captura
  `not_null_violation`, porque sob FORCE RLS a contagem do dono comum volta 0 mesmo com órfãos).

Evidência (Postgres 16.15 + pgvector EFÊMERO no sandbox do agente; nada em homologação/produção):
- `prisma migrate deploy` de todas as 166 migrações num banco vazio: OK; `verify:migration-drift`
  (`--from-config-datasource --to-schema`) e `--from-migrations --to-schema`: "No difference detected", exit 0.
- Banco com as migrações da main + 1 `AILog`, 1 `AgentMemory` e 1 `Prompt` com `organizationId` NULL:
  `migrate deploy` aplica a A (dados preservados, `AILog.success = true`, `leadId` NULL) e aborta a B com a
  mensagem DEM-20261211-010 (P0001); coluna continua nula, órfão intacto.
- Mesma B rodada como dono não superuser e sem BYPASSRLS (contagem vê 0): a segunda camada aborta com a
  mensagem de ação; nada muda.
- Recuperação: órfão resolvido, `prisma migrate resolve --rolled-back <B>`, novo `migrate deploy`: OK, sem deriva.
- A e B reexecutadas sobre banco já migrado: no-op (idempotentes).

Pendente: (1) revisão da 12 (dona de `prisma/migrations/**`); (2) pré-checagem B-2 do parecer, por quem tem
acesso ao banco com papel dono/BYPASSRLS — se houver órfão, decisão do Marcelo (reatribuir ou expurgar) antes da B.
