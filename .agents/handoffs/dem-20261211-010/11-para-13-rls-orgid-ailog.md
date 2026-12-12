- De: 11 (Pietro)
- Para: 13 (Nilo)
- Onda: DEM-20261211-010
- Status: aberto
- Prioridade: alto
- Bloqueador-ref: B-10
- Sprint destino: a definir pelo 00 (depois da migração A/B do PR #774)

## Problema
Com `Prompt.organizationId` e `AIPendingAction.organizationId` NOT NULL, as policies RLS dessas tabelas podem
(e devem) deixar de tratar NULL. `AILog`, `Birthub360CallResult`, `Setting`, `AgentMemory` e `KnowledgeChunk`
continuam nulo-aceitos: suas policies NÃO podem ser endurecidas sem quebrar escritas legítimas (AILog sem
tenant, ver `20260813230000_fix_ailog_rls_unattributed_internal_writes`).

## Arquivo(s) envolvido(s)
`scripts/security/rls-coverage.ts`, `scripts/security/check-rls-coverage.ts`, policies em migrações (12).

## Evidência
- Policies atuais de `Prompt` e `AIPendingAction` (`20260825120000_scope_rls_bypass_to_bootstrap_allowlist`)
  já são só `current_setting('app.current_tenant_id', TRUE) = "organizationId"`, sem ramo NULL nem bypass.
- `npx tsx scripts/security/check-rls-coverage.ts` no PR #774: OK (139 tabelas).

## Alteração necessária
1. Revisar policies de `Prompt` e `AIPendingAction`: remover ramos `organizationId IS NULL` se existirem.
2. Confirmar que as colunas novas (`AILog.success/errorCode`, `AgentMemory.leadId`) não exigem policy nova
   (herdam a da tabela). 
3. Teste de acesso cruzado: tenant A não lê `AgentMemory` por `leadId` de tenant B.

## Teste esperado
`check-rls-coverage` verde; teste cross-tenant em `AgentMemory` filtrando por `leadId`.

## Contexto adicional
As migrações do PR #774 não tocam policy nenhuma. Nada foi aplicado em banco real.
