# Parecer de Auditoria Independente — ONDA-025 (`agente/00-onda-025-fixes` @ `1e0deddfd3`)

- **Auditor:** Agente 09 — Silas (Squad 00 · Auditoria Independente)
- **Data:** 2026-12-02
- **Missão:** `HOMOLOGACAO-20261201-ONDA-025`
- **Branch / SHA Auditado:** `agente/00-onda-025-fixes` @ `1e0deddfd3` (sobre `integracao/onda-025-main` @ `ca8662b68a`)
- **Worktree Auditada:** `C:\Users\Marcelo\birthub-wt\onda-025-limpo`
- **Branch de Freeze Verificada:** `feat/gemini-api-suite` @ `c0afdd69713229ebece4fa842536b8b480e56c9c`
- **Documentos Analisados:**
  - `d:\Github\Birthub-360\.agents\runs\20261202-onda-025-homologacao-relatorio.md`
  - `d:\Github\Birthub-360\.agents\MISSAO_ATIVA-ONDA-025-HOMOLOGACAO-20261201.md`
  - `d:\Github\Birthub-360\.agents\handoffs\00-para-13-apikey-rls-select-only-20261202.md`
  - `d:\Github\Birthub-360\.agents\handoffs\00-para-44-69-whatsapp-businesswindow-desligada-20261202.md`

---

## Veredito: **APROVADO COM RESSALVAS**

As correções aplicadas nos 4 commits temáticos de `agente/00-onda-025-fixes` (`1e0deddfd3`) atendem aos critérios de isolamento multi-tenant, segurança de RLS, arquitetura de dependências (`depcruise`) e escopo da ONDA-025, sem contaminação da suíte em freeze (`feat/gemini-api-suite`). Permanecem registradas 5 ressalvas não bloqueantes para acompanhamento de governança e correção na sequência.

---

## 1. Verificação Git, Escopo e Isolamento da Worktree

1. **Histórico (`git log -n 6 --oneline`):** confirmados exatamente 4 commits temáticos sobre `ca8662b68a`:
   - `c10cb0e9ee` — `fix(test-harness): corrigir ordem de FK em deleteOrganizationsAsOwner, AuditLog append-only e timeouts de integração`
   - `8016cac556` — `test(crm360): alinhar testes de transição de estágio e RBAC ao contrato POS3-42 (mesmo funil)`
   - `8bc9acb9c4` — `fix(whatsapp): extrair businessWindow para shared/policies e ligar enforceBusinessWindow em envios automatizados (W1)`
   - `1e0deddfd3` — `fix(security): restringir bypass RLS de APIKey a FOR SELECT e isolar lastUsedAt por tenant`
2. **Estado da worktree (`git status`):** zero modificações em arquivos rastreados; apenas `docs/homologacao/evidence-fase-05/performance-metrics.json` como arquivo untracked de evidência.
3. **Separação do freeze Gemini API Suite (`c0afdd69713229ebece4fa842536b8b480e56c9c`):** verificado via `git ls-files` e `git diff ca8662b68a..1e0deddfd3 -- src/features/intelligence/` que nenhum dos 6 arquivos da suíte Gemini API (`AISuiteHub.tsx`, `ai-suite.routes.ts`, `gemini-features.routes.ts`, `gemini-features.routes.test.ts`, `geminiApiSuite.service.ts`, `geminiApiSuite.service.test.ts`) foi incluído em `agente/00-onda-025-fixes`.

---

## 2. Auditoria Técnica dos Diffs Críticos

### 2.1 `1e0deddfd3` — RLS `APIKey` (`FOR SELECT`-only bypass) e `lastUsedAt`
- **`prisma/migrations/20261202000000_apikey_rls_bypass/migration.sql`:** remove a policy única anterior e define políticas separadas por operação. Apenas `tenant_isolation_select` (`FOR SELECT`) aceita `current_setting('app.bypass_rls', true) = 'on'`. As políticas `tenant_isolation_insert`, `tenant_isolation_update` e `tenant_isolation_delete` exigem estritamente `"organizationId" = current_setting('app.current_tenant_id', true)`.
- **`src/lib/prisma-interceptors.ts`:** `'APIKey'` adicionado a `BYPASS_RLS_ALLOWED_MODELS` (linha 143), mantendo o bypass em produção restrito à allowlist explícita.
- **`src/features/api-keys/apiKey.service.ts`:** em `verifyApiKey`, a atualização fire-and-forget de `lastUsedAt` passou a executar dentro de `requestContext.run({ tenantId: row.organizationId }, ...)` (linhas 114–118), criando novo contexto no `AsyncLocalStorage` sem `bypassRls: true` e garantindo isolamento por `organizationId` real da chave.
- **`tests/integration/api-keys-tenant-isolation.test.ts`:** cenários de criação, listagem, revogação, verificação e unicidade de `keyHash` executam com `requestContext.run({ tenantId })` explícito e validam isolamento cross-tenant.

### 2.2 `8bc9acb9c4` — `businessWindow.ts` e `enforceBusinessWindow: true`
- **`src/shared/policies/businessWindow.ts` & `src/features/cadence/domain/businessWindow.ts`:** política de janela comercial extraída para `shared/policies` com re-export de compatibilidade em `cadence/domain/businessWindow.ts`, eliminando a violação `no-cross-feature-imports` entre `whatsapp` e `cadence`.
- **Envios automatizados vs. manuais:** `enforceBusinessWindow: true` habilitado em `src/features/cadence/infra/dispatchers/CadenceDispatchers.ts` (linha 235) e `src/features/crm/jobs/followUp.worker.ts` (linha 72), preservando envios manuais (`/api/whatsapp/send`) sem trava, com cobertura unitária verificada em `whatsapp.routes.test.ts`, `whatsapp-queue-dlq.test.ts`, `followUp.worker.test.ts` e `cadenceTemplateRendering.test.ts`.

---

## 3. Verificação Independente Executada pelo Auditor

Executado diretamente na worktree `C:\Users\Marcelo\birthub-wt\onda-025-limpo` sobre `1e0deddfd3`:
- `npx tsc --noEmit` → `EXIT=0`
- `npm run lint:architecture` (`depcruise`) → `EXIT=0` (`no dependency violations found (2074 modules, 6811 dependencies cruised)`)

---

## 4. Consistência Documental e Ressalvas Registradas

O relatório `.agents/runs/20261202-onda-025-homologacao-relatorio.md` e o fechamento `.agents/MISSAO_ATIVA-ONDA-025-HOMOLOGACAO-20261201.md` refletem com precisão os SHAs, commits, handoffs e resultados observados.

Ficam registradas as seguintes **ressalvas** para governança pós-homologação:
1. **Integração `capability-engine.test.ts` (`121/122` arquivos):** falhou por timeout na execução concorrente (`63922ms > 60000ms`) e apresentou falha no `beforeAll` (`AgentCapabilityGrant_capabilityDefinitionId_fkey`) na reexecução isolada contra `.env.test` (mesmo com `scripts/seed-capability-engine.ts` passando diretamente). Requer investigação e estabilização pelo Squad 00/10.
2. **`npm run check:hotspots`:** 11 arquivos pré-existentes >1000 linhas com exceções vencidas em `2026-11-30` em `docs/architecture/HOTSPOT_EXCEPTIONS.md` (necessita renovação ou modularização).
3. **`DELETE /api/leads/:id` cross-tenant em runtime (`:3024`):** isolamento funcional preservado (recurso do Tenant A não é removido), porém retorna HTTP `500` em vez de `404` explícito.
4. **`package-lock.json`:** 398 entradas pré-existentes sem `resolved` (handoff pré-existente do Agente 02).
5. **Arquivo untracked na worktree:** `docs/homologacao/evidence-fase-05/performance-metrics.json` permanece não rastreado em `C:\Users\Marcelo\birthub-wt\onda-025-limpo`.
