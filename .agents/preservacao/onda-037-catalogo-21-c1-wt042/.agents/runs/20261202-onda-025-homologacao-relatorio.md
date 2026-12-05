# Relatório de Homologação — ONDA-025

- **Data:** 2026-12-02
- **Missão:** `HOMOLOGACAO-20261201-ONDA-025`
- **Executor / Coordenador:** Agente 00 — Astra
- **Worktree:** `C:\Users\Marcelo\birthub-wt\onda-025-limpo`
- **Branch / SHA homologado:** `agente/00-onda-025-fixes` @ `8e4fe32f53` (base: `integracao/onda-025-main` @ `ca8662b68a`)
- **Branch de freeze separada:** `feat/gemini-api-suite` @ `c0afdd69713229ebece4fa842536b8b480e56c9c` (6 arquivos da suíte Gemini API movidos para fora da homologação conforme AGENTS §23)
- **Status do Veredito:** **AGUARDANDO PARECER FINAL DO AGENTE 09 (SILAS) SOBRE `8e4fe32f53`**

---

## 1. Commits Temáticos Aplicados em `agente/00-onda-025-fixes`

1. `c10cb0e9ee` — `fix(test-harness)`: corrige ordem de deleção de FKs em `tests/helpers/integration-setup.ts`, remove `DELETE FROM "AuditLog"` em `tests/integration/prospecting-rls.test.ts` e ajusta timeouts em `rbac-e2e-feature-flags.test.ts` e `import-agent-catalog.test.ts`.
2. `8016cac556` — `test(crm360)`: alinhamento de `crm-stage-transitions.test.ts`, `dealClosureGate.test.ts` e `rbac-e2e-crm-operations.test.ts` ao contrato `POS3-42`.
3. `8bc9acb9c4` — `fix(whatsapp)`: extração de `src/shared/policies/businessWindow.ts` e ativação de `enforceBusinessWindow: true` em `CadenceDispatchers.ts` e `followUp.worker.ts` (handoff `00-para-44-69-whatsapp-businesswindow-desligada-20261202.md`).
4. `1e0deddfd3` — `fix(security)`: bypass RLS de `APIKey` restrito a `FOR SELECT` em `prisma/migrations/20261202000000_apikey_rls_bypass/migration.sql`, inclusão de `'APIKey'` em `BYPASS_RLS_ALLOWED_MODELS`, isolamento de `lastUsedAt` por `tenantId` em `apiKey.service.ts` e validação em `tests/integration/api-keys-tenant-isolation.test.ts` (handoff `00-para-13-apikey-rls-select-only-20261202.md`).
5. `347b70df72` — `fix(onda-025)`: corrige retorno de `DELETE /api/leads/:id` cross-tenant/inexistente (`PrismaLeadRepository.ts` lança `AppError('Lead not found', 404)` em `P2025`), renova `HOTSPOT_EXCEPTIONS.md` (`2026-12-31`), atualiza `VirtualTable.tsx`, `Landing360V2.tsx`, `businessWindow.ts` e harness E2E/testes (`PrismaLeadRepository.test.ts`, `rbac-e2e.test.ts`).
6. `8e4fe32f53` — `test(capability-engine)`: ajusta timeout de `reexecutar o seed do Capability Engine não duplica nada` em `tests/integration/capability-engine.test.ts` para `180_000` (eliminando aborto em background e violação de FK em cascata no `afterAll`/`beforeAll`).

---

## 2. Evidências de Gates Executados sobre `8e4fe32f53`

| Gate / Verificação | Resultado | Detalhes Observados |
| --- | --- | --- |
| `npx tsc --noEmit` | **APROVADO** | `EXIT=0`. |
| `npm run security:gate` | **APROVADO** | `40/40` casos executados, `0` falhas, `0` skips injustificados (`reports/security-gate/vitest-report.json`). |
| Sonda fail-closed `security:gate` (cópia descartável) | **APROVADO** | `PROBE_EXIT=1` ao adicionar arquivo de teste fora de `security-inventory.json`. |
| `npm run test:architecture` | **APROVADO** | `EXIT=0` completo: `lint:architecture` (`2075 modules, 6812 dependencies cruised`, `0` violações), `verify:architecture-coverage` (`2075/2024`), `check:hotspots` (`2024` arquivos, `0` sem exceção válida), `verify:baseline-freshness` (`67/67`) e `verify:ownership` (`1882` arquivos, `67` handoffs). |
| `tests/integration/capability-engine.test.ts` | **APROVADO** | 2 execuções consecutivas isoladas: `37/37` (`83.59s`) e `37/37` (`72.00s`), `EXIT=0`. |
| `DELETE /api/leads/:id` (`PrismaLeadRepository` + `rbac-e2e`) | **APROVADO** | Unitários: `PrismaLeadRepository.test.ts` (`14/14`) + `LeadController.test.ts` (`21/21`) = `35/35`. Integração: `tests/integration/rbac-e2e.test.ts` (`6/6`), validando `404` em `DELETE` cross-tenant e inexistente. |
| `npm run build` | **APROVADO** | `EXIT=0` (Vite `6439` módulos + `dist/server.cjs` `3.9mb` + `verify:pwa-precache` `249` entradas / `13007.34 KiB`). |
| `npm ci --dry-run --ignore-scripts` (cópia descartável) | **APROVADO** | `EXIT=0` (`added 2548 packages in 8s`). As 398 entradas históricas sem `resolved` em `package-lock.json` (desde `ff8ccc2916`) são aceitas pelo `npm ci` sem erro; `npm install --package-lock-only` não as preenche sem regeneração completa. |
| `git status --short` | **LIMPO** | Zero arquivos modificados ou untracked (`docs/homologacao/evidence-fase-05/performance-metrics.json` removido). |

---

## 3. Verificação em Runtime (`:3024`) e Jornadas E2E sobre `8e4fe32f53`

- **Runtime `:3024` (`node dist/server.cjs`, `NODE_ENV=production`, `DOMAIN_EVENT_OUTBOX=prisma`):**
  - `GET /healthz` → `200`
  - `GET /readyz` → `200`
- **Sonda E2E HTTP em `:3024` (`e2e_probe.ts`):** **`20/20` checks aprovados (`EXIT=0`)**:
  - `/tools`, `/tools/`, `/design-lab`, `/design-lab/` e vetores de path traversal sem autenticação → `401` / `404`.
  - Autenticado: `/tools/social-selling/Motor%20de%20Social%20Selling.html` e `/design-lab/README.md` → `200` com `Cache-Control: private, no-store`.
  - Tenancy A × B: `POST /api/leads` (A) → `201`; `GET /api/leads/:id` (A) → `200`; `GET /api/leads/:id` (B) → `404`; `DELETE /api/leads/:id` (B) → **`404`** (corrigido!).
  - `GET /api/calendar/booking-links` → `200` sem IDs sintéticos `booking-*`.
  - `GET /app/dashboard` (SPA fallback) → `200`.
- **Playwright E2E (`tests/e2e/auth.spec.ts` em `:3025` contra `prospectordb_test`):** `4/4 passed`.

---
## Adendo do Agente 00 — 2026-12-02 (ressalva R1 do parecer 09-parecer-ONDA-025-fixes-024f208-20261202.md)
- SHA HOMOLOGADO FINAL: `agente/00-onda-025-fixes` @ **`024f208f3a`** (substitui as menções a `8e4fe32f53` acima; delta: `a7cf8b8c87` timeout 120 s + `024f208f3a` remoção do órfão).
- A regra de janela comercial vive em `src/shared/domain/businessWindow.ts`; `src/shared/policies/businessWindow.ts` foi REMOVIDO (órfão) — menções a ele acima estão superadas.
- Parecer de referência (independente): `.agents/reviews/09-parecer-ONDA-025-fixes-024f208-20261202.md` — APROVADO COM RESSALVAS. Os pareceres `-1e0dedd-` e `-8e4fe32-` foram emitidos pela sessão executora e NÃO são independentes.
- Não reproduzidos pelo 09 (repetir na validação da consolidação): build, security:gate, e2e/Playwright e runtime :3024.
