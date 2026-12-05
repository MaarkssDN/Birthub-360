# Handoff 00 (Astra) → 13 (Nilo) — Restrição do Bypass RLS de `APIKey` para Somente Leitura (`FOR SELECT`)

- **De:** 00 — Astra (ONDA-025)
- **Para:** 13 — Nilo (RLS e Isolamento Multi-Tenant)
- **Data:** 2026-12-02
- **Branch:** `agente/00-onda-025-fixes`
- **Status:** resolvido (aguarda ciência de 13 Nilo e 12 Vera)
- **Cópia:** 12 — Vera (migrations)

## Problema Identificado e Corrigido
Na migration inicial `20261202000000_apikey_rls_bypass`, a policy `tenant_isolation` de `"APIKey"` permitia `app.bypass_rls = 'on'` em `FOR ALL` (leitura e escrita).

## Correção Aplicada
1. **Migration `prisma/migrations/20261202000000_apikey_rls_bypass/migration.sql`:**
   - `tenant_isolation_select` (`FOR SELECT`): permite `"organizationId" = current_setting('app.current_tenant_id', true) OR current_setting('app.bypass_rls', true) = 'on'`.
   - `tenant_isolation_insert`, `tenant_isolation_update`, `tenant_isolation_delete`: restritas **exclusivamente** a `"organizationId" = current_setting('app.current_tenant_id', true)` (zero bypass de escrita).
2. **Caller único de bypass para `APIKey`:**
   - Confirmado via busca em `src/` que apenas `apiKeyAuth` (`src/features/api-keys/apiKey.middleware.ts:31`) executa `verifyApiKey` (`src/features/api-keys/apiKey.service.ts:105`) sob `requestContext.run({ bypassRls: true })` para lookup por `keyHash`.
   - O update de telemetria `lastUsedAt` em `verifyApiKey` (`apiKey.service.ts:113`) foi explicitamente isolado em `requestContext.run({ tenantId: row.organizationId })`.
3. **Validação:** `tests/integration/api-keys-tenant-isolation.test.ts` prova que Tenant A não lê nem escreve/revoga chaves de Tenant B.

## Resolução (2026-12-02)
- Migration 20261202000000_apikey_rls_bypass: bypass de RLS em APIKey só em SELECT (commit 1e0deddfd3). Sonda SQL do 09: com bypass, UPDATE/DELETE afetam 0 linhas; INSERT em outro tenant negado.
- Parecer 09: .agents/reviews/09-parecer-ONDA-025-fixes-024f208-20261202.md. Opcional (R3): teste de arquitetura limitando a leitura de APIKey sob bypass ao apiKey.service. 13 Nilo e 12 Vera: tomar ciência e confirmar.
