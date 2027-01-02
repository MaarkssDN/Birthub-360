De: 13 — Nilo
Para: 12 — Vera (cc 11 Pietro, 70 Orion, 09 Silas)
Onda: C28
Status: aberto
Prioridade: bloqueador
Bloqueador-ref: B-10
Sprint destino: próxima migration disponível
Dono da resposta: 12 Vera
Dono do insumo: 13 Nilo (este handoff + teste)
Base/HEAD: main fa85e988db7702f329f3987a7a67deefcdea69fb
Última ação comprovada: auditoria C28 via conector GitHub em 2027-01-02
Próximo passo e previsão: Vera revisar SQL abaixo e aplicar como migration; sem previsão de data (depende da fila de migrations)

## Problema
As tabelas do checkpointer LangGraph (`checkpoints` e correlatas criadas pelo
PostgresSaver) não têm RLS: `src/lib/ai/checkpointer.ts` declara "SEM RLS" e usa
`pg.Pool` próprio, fora da extensão do Prisma. O isolamento é só o prefixo
`organizationId:` em `thread_id` — separação por convenção, não pelo banco (§26).
Como as tabelas não estão no schema Prisma, o gate `verify:rls-coverage` não as vê.

## Arquivo(s) envolvido(s)
- `src/lib/ai/checkpointer.ts` (Squad 70), `src/lib/queue/checkpointerPrune.worker.ts`
- Nova migration em `prisma/migrations/<timestamp>_checkpointer_rls/` (dona: 12)

## Evidência
Busca no repo (main fa85e98): comentário "SEM RLS" em checkpointer.ts;
`thread_id` no formato `organizationId:session-agentType-<ts>` em
checkpointerPrune.worker.ts; nenhum teste cruzado A/B para checkpoints.

## Alteração necessária
1. Confirmar a lista real de tabelas do PostgresSaver no banco de homologação
   (checkpoints, checkpoint_blobs, checkpoint_writes, checkpoint_migrations —
   nomes a confirmar, não assumir).
2. Migration expand-only: ENABLE + FORCE RLS nas tabelas com `thread_id`, policy
   `USING (split_part(thread_id, ':', 1) = current_setting('app.current_tenant_id', true)
   OR current_setting('app.bypass_rls', true) = 'on')` e WITH CHECK equivalente.
   Pré-requisito: o pool do checkpointer precisa setar `app.current_tenant_id`
   por operação (handoff 13→11/70) — sem isso, FORCE RLS quebra o runtime;
   aplicar só depois desse pré-requisito, ou em modo permissivo temporário documentado.
3. Na mesma leva, aplicar a migration de catálogos do PR #1494 e esvaziar
   `KNOWN_OPEN_CATALOG_WRITE_FINDINGS`.

## Teste esperado
`tests/integration/rls-cross-tenant-checkpointer-catalog.test.ts` com
`RLS_C28_EXPECT_ENFORCED=1` verde: B não lê checkpoint de A; tenant não escreve
em catálogo global. Rollback documentado no cabeçalho da migration.
