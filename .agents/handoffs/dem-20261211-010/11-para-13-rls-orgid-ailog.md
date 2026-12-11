- De: 11 (Pietro)
- Para: 13 (Nilo)
- Onda: DEM-20261211-010
- Status: aberto
- Prioridade: alto
- Bloqueador-ref: B-10

## Problema
Com `Prompt.organizationId` e `AIPendingAction.organizationId` NOT NULL, as policies RLS dessas tabelas podem
(e devem) deixar de tratar NULL. `AILog`, `Birthub360CallResult`, `Setting`, `AgentMemory` e `KnowledgeChunk`
continuam nulo-aceitos: suas policies NÃO podem ser endurecidas sem quebrar escritas legítimas (AILog sem
tenant, ver `20260813230000_fix_ailog_rls_unattributed_internal_writes`).

## Arquivo(s) envolvido(s)
`scripts/security/rls-coverage.ts`, `scripts/security/check-rls-coverage.ts`, policies em migrações (12).

## Alteração necessária
1. Revisar policies de `Prompt` e `AIPendingAction`: remover ramos `organizationId IS NULL` se existirem.
2. Confirmar que as colunas novas (`AILog.success/errorCode`, `AgentMemory.leadId`) não exigem policy nova
   (herdam a da tabela). 
3. Teste de acesso cruzado: tenant A não lê `AgentMemory` por `leadId` de tenant B.

## Teste esperado
`check-rls-coverage` verde; teste cross-tenant em `AgentMemory` filtrando por `leadId`.
