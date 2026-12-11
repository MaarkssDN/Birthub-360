- De: 11 (Pietro)
- Para: 12 (Vera)
- Onda: DEM-20261211-010 (correção autorizada dentro do freeze: LGPD/tenancy)
- Status: aberto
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
