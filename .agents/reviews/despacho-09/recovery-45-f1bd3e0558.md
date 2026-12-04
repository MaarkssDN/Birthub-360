# Parecer Silas — Re-revisão B1 · `recovery/agente-45-crm-agenda-20261125` @ `f1bd3e0558`

**Auditor:** Agente 09 — Silas
**Data:** 2026-11-26
**Branch auditada:** `recovery/agente-45-crm-agenda-20261125` (worktree `D:\Github\wt-recovery-45`)
**HEAD auditado:** `f1bd3e0558`
**Veredito:** **APROVADO-COM-RESSALVAS**

> Nota de método: auditor em modo read-only sem shell — verificação por inspeção
> direta de código-fonte, mocks, baseline e refs git. Gates numéricos são os
> declarados no handoff §4 e devem ser confirmados no CI. Escopo fechado pelo
> coordenador via `git diff origin/main...HEAD --stat` (7 arquivos, cirúrgico).

## 1. B1 — CORRIGIDO

`src/features/activities/services/activity.service.ts`:

- `create()` (linhas 139–164): `runInTransaction(async (tx) => { tx.activity.create …; tx.timelineEvent.create … }, { organizationId })`. Sem `prisma.$transaction`.
- `update()` (linhas 194–212): `runInTransaction` com `tx.activity.update` + `tx.timelineEvent.create` somente quando `statusChanged`. Automação "Atividade concluída" permanece best-effort pós-commit (`.catch(logger.error)`).
- `findAll()` (linhas 89–99): único `$transaction` array-form restante, com `biome-ignore` coberto pela entrada do baseline `no-prisma-tx-escape.baseline.json:17-19`. Paridade baseline↔uso preservada.

Semântica preservada: validações e pre-check `findFirst` com `deletedAt: null` fora da transação; `where` do update mantém `organizationId`; `TimelineEvent` sem `organizationId` próprio (tenant via `leadId` + `app.current_tenant_id`) — correto.

## 2. `runInTransaction` — mecanismo correto

`src/lib/prisma.ts:643-703`: `$transaction` interativa com `set_config('app.bypass_rls','off',true)` + `set_config('app.current_tenant_id', $1, true)`, `TransactionalClient` via ALS, fail-closed sem tenant, `TransactionTenantMismatchError`, `afterCommit` pós-COMMIT. Padrão idêntico a `publicLead.service.ts:116` e `integrations/bitrix/service/leads.ts:329`.

## 3. Testes

- Mocks de `@/lib/prisma` exportam `runInTransaction` executando callback com tx.
- R2 resolvida: assert direto de `runInTransaction` com `{ organizationId: 'test-org-id' }` + `activity.update` + `timelineEvent.create` no update.
- `activityTenantAndDate.test.ts` ajustado (necessário — também mocka `lib/prisma`).
- Serviço legado é caminho ativo: `aiPendingAction.service.ts:137` e `opsTools.ts:78` chamam `activityService.create`.

## 4. Gates declarados — plausíveis

- Biome lint limpo nos arquivos alterados.
- Baseline test 13/14: falha S3 confirmada ambiental — `node_modules/@biomejs/biome` = 2.5.14 vs 2.6.8 exigido por `package-lock.json:2374`; asserts estáticos do baseline passaram. Pendente `npm ci`.
- tsc: 2 erros pré-existentes não relacionados (`swarmAudit.service.ts`, `cookie-security.ts`) — deriva de client Prisma desatualizado.
- Integração: bloqueada por Docker offline — executar no CI antes de merge.

## 5. Escopo — fechado pelo coordenador

`git diff origin/main...HEAD --stat`: 7 arquivos — `activity.service.ts`, `activity.service.test.ts`, `automation-triggers.test.ts`, `activityTenantAndDate.test.ts`, handoff despacho-09, `45-relatorio-round2.md`, `45-para-04-atividades-agenda-bugs.md`. Cirúrgico, dentro do domínio activities/tests/docs.

## 6. Branch original intacta

`agente/45-crm-agenda-onda3` = `2bf6ffe312aa390da8e36112c964f0ae8318619f` (local e remoto). Intocada.

## 7. `?owner=` iCal — manter a main

`ActivityController.ts:111-120` ignora `req.query.owner` deliberadamente — feed usa `user.name` do autenticado. A RBAC self/ADMIN/GESTOR alegada para a branch original **não se confirma** no código da ponta `2bf6ffe312`. Main é objetivamente mais restritiva (evita enumeração cross-user via `.ics`). Se produto quiser o filtro, reimplementar sobre a main com RBAC + testes de negação + revisão de segurança/LGPD.

## Ressalvas remanescentes

| # | Ressalva | Status |
|---|---|---|
| R1 | Cobertura de tenant no create | Considerada resolvida (asserts de `runInTransaction` + `{ organizationId }`) |
| R2 | update() sem assert direto de transação | **RESOLVIDA** |
| R3 | Mock de `runInTransaction` é pass-through — não prova RLS/`current_tenant_id` real | PERMANECE (mitigada por ser o helper oficial; testes de integração pendentes no CI) |
| R4 | `findAll()` legado em `$transaction` array-form | PERMANECE por design (baseline congelado; migração futura recomendada) |

Adicional do parecer anterior: `PrismaActivityRepository.updateWithTimeline` (`PrismaActivityRepository.ts:200-212`) segue não-atômico — caminho principal da API; follow-up fora do escopo, registrar.

## Pendências para integração

1. `npm ci` para alinhar Biome 2.6.8 → re-rodar baseline test (esperado 14/14).
2. CI: suíte de integração (Docker) + `tsc --noEmit` para confirmar os 2 erros pré-existentes.
3. Push/merge da branch de recuperação depende de autorização humana (não autorizada nesta missão).
