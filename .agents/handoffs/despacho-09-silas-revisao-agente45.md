# Handoff — Despacho-09: Reconciliação técnica `agente/45-crm-agenda-onda3`

**De:** Devin (execução técnica autorizada pelo Orquestrador Humano, 2026-11-25)
**Para:** Agente 09 — Silas (parecer independente)
**Cc:** Agente 00 — Astra; Agente 45 — Otto (ownership do domínio)
**Branch de recuperação:** `recovery/agente-45-crm-agenda-20261125`
**Worktree:** `D:\Github\wt-recovery-45`
**Base:** `origin/main` @ `9a3c2182b2`
**Branch original preservada:** `agente/45-crm-agenda-onda3` @ `2bf6ffe312` (intocada, sem force push/rebase)

## 1. Sumário executivo

A branch original possui 8 commits exclusivos (~651 linhas). A análise semântica
commit-a-commit concluiu que **a main já incorporou equivalentes de quase todo o
delta** via `src/features/activities/domain/activityDate.ts`,
`src/features/activities/infra/leadOwnership.ts` e fixes correlatos. O único
delta funcional real ainda ausente na main era a **atomicidade transacional do
serviço legado** `activity.service.ts` (create/update gravando Activity +
TimelineEvent sem `$transaction`). Esse delta foi portado, com testes de
regressão. Nada foi duplicado: nenhuma segunda implementação de regra de datas
foi criada.

## 2. Tabela de classificação do delta

| Alteração original (branch 45) | Situação na main | Decisão | Arquivo resultante | Teste |
|---|---|---|---|---|
| `civilDateKeyInZone` | Equivalente: `civilDateInZone` em `domain/activityDate.ts` | Já implementada | — | existentes em `activityDate.test.ts` |
| `civilDayRangeInZoneToUtcIso` | Equivalente: `civilDayRangeUtc` | Já implementada | — | existentes |
| `normalizeActivityDateToUtcIso` | Equivalente: `parseActivityDate` | Já implementada | — | existentes |
| `wallTimeInZoneToUtcIso` (calendar.utils.ts) | Duplicado deliberado na main (comentário cita agente-41) | Substituída/mantida | — | existentes |
| `leadScopeGuard.ts` (`assertLeadInOrganization`) | Equivalente: `assertActivityLeadInTenant` em `infra/leadOwnership.ts` | Já implementada | — | existentes |
| Filtros `deletedAt` (soft delete) em queries | Já na main | Já implementada | — | existentes |
| Guard de `leadId` por tenant no controller/service | Já na main | Já implementada | — | existentes |
| `?date=` como range civil (não instante) | Já na main | Já implementada | — | existentes |
| Fix iCal wall-time (VTIMEZONE/Z) | Já na main | Já implementada | — | existentes |
| Fixes de data em `ActivityList.tsx` | Já na main | Já implementada | — | — |
| **`?owner=` com RBAC self/ADMIN/GESTOR no feed .ics** | Main **removeu intencionalmente** o parâmetro (versão mais restritiva, ignora `owner`) | **NÃO portada** — requer decisão humana/Silas; main é mais segura | — | — |
| Owner filter case-insensitive em `ActivityUseCases` | Parcial/marginal | Não portada (cosmética, sem requisito) | — | — |
| **`$transaction` em create/update do serviço legado** | **Ausente** — `PrismaActivityRepository` já usa, legado não | **PORTADA** | `src/features/activities/services/activity.service.ts` | `activity.service.test.ts` (+2 testes) |
| Mock `$transaction` em automation-triggers.test.ts | Necessário para update() não quebrar | PORTADA (ajuste de teste) | `tests/unit/features/automation-triggers.test.ts` | — |
| Docs: `45-relatorio-round2.md`, status do handoff 45→04 | Ausentes/desatualizados | PORTADOS | `.agents/runs/onda-3/45-relatorio-round2.md`, `.agents/handoffs/onda-3/45-para-04-atividades-agenda-bugs.md` | — |

## 3. O que foi implementado (diff da branch de recuperação)

> **Atualização pós-reprovação do Silas (B1):** o parecer reprovou o uso de
> `prisma.$transaction` (array) em `create()`/`update()` — viola a regra
> estática `no-prisma-tx-escape` (severity error) e o baseline congelado.
> Correção aplicada no commit `f6a12560b1`: ambas as escritas migraram para
> `runInTransaction(fn, { organizationId })` de `src/lib/prisma.ts` (mesmo
> padrão de `publicLead.service.ts`), que executa as operações no tx real com
> `app.current_tenant_id` setado. Semântica preservada: timeline só quando o
> status muda; automação "Atividade concluída" continua best-effort pós-commit
> com `.catch(logger.error)`; validações/pre-checks do `update()` seguem fora
> da transação.

1. `src/features/activities/services/activity.service.ts`
   - `create()`: `tx.activity.create` + `tx.timelineEvent.create` dentro de
     `runInTransaction(..., { organizationId })`.
   - `update()`: `tx.activity.update` + `tx.timelineEvent.create` (só quando
     `data.status` muda) na mesma `runInTransaction`; automação best-effort
     mantida fora/após o commit.
   - `findAll()` mantém o `$transaction` array-form legado já coberto pelo
     baseline (`biome-ignore` + entrada em `no-prisma-tx-escape.baseline.json`).
2. `tests/unit/features/activities/services/activity.service.test.ts`
   - Mock de `@/lib/prisma` passou a exportar `runInTransaction` (executa o
     callback com um tx que delega aos mesmos mocks de model).
   - Asserts atualizados: `create` e `update` verificam chamada de
     `runInTransaction` com `{ organizationId }` e as duas escritas dentro do
     tx (cobre R2 do parecer — update() agora tem assert direto de transação).
3. `tests/unit/features/automation-triggers.test.ts`
   - Mesmo ajuste de mock (`runInTransaction` no lugar do `$transaction`
     array-form, que não é mais usado por `update()`).
4. `src/features/activities/__tests__/activityTenantAndDate.test.ts`
   - Mock de `../../../lib/prisma.js` passou a exportar `runInTransaction`
     (necessário: o teste chama `activityService.create` do serviço legado).
5. Documentação da branch original portada (relatório round-2 + status do handoff).

## 4. Validação

Re-executada após a correção do B1 (commit `f6a12560b1`), neste worktree:

- `npx biome lint` nos arquivos alterados (`activity.service.ts`,
  `activity.service.test.ts`, `automation-triggers.test.ts`,
  `activityTenantAndDate.test.ts`): **LIMPO** — zero diagnósticos,
  nenhum `no-prisma-tx-escape`.
- `npx tsc --noEmit`: **executado** — 2 erros, ambos em arquivos NÃO
  alterados e pré-existentes/ambientais:
  `src/features/intelligence/services/swarmAudit.service.ts(5,38)`
  (`swarmAuditLog` ausente no PrismaClient — client Prisma desatualizado no
  node_modules) e `src/lib/auth/cookie-security.ts(20,3)` (tipos de env).
  Nenhum erro novo nos arquivos desta correção.
- `npx vitest run -c vitest.unit.config.ts tests/unit/features/activities/services/activity.service.test.ts tests/unit/features/automation-triggers.test.ts`:
  **15/15 PASS** (11 + 4).
- `npx vitest run -c vitest.unit.config.ts src/features/activities/__tests__/activityTenantAndDate.test.ts`:
  **9/9 PASS**.
- `npx vitest run -c vitest.unit.config.ts tests/unit/architecture/prisma-tx-escape-baseline.test.ts`:
  **13/14 PASS**. Todos os asserts do baseline estático passaram
  ("nenhum uso suprimido fora do baseline", "paridade com o .grit", "cada
  supressão cobre exatamente 1 uso"). A única falha é o fixture S3 do Biome:
  `node_modules/@biomejs/biome` está em **2.5.14** mas o `package-lock.json`
  exige **2.6.8** — **BLOQUEADO POR AMBIENTE** (node_modules divergente do
  lockfile; o teste aborta no assert de versão antes de qualquer lint).
  Não é regressão da correção.
- Testes de integração: **BLOQUEADOS POR AMBIENTE** (Docker daemon offline) —
  executar no CI.
- Incidente ambiental registrado: durante a reparação do `node_modules`, 95
  pacotes foram restaurados a partir de `C:\Github_ORIGEM_TEMP_MIGRACAO` (cópia
  pré-migração intacta). Lista em `_backups/saneamento-20261124/reports/nm-missing.txt`.
  **Ação pendente:** `npm ci` para alinhar node_modules ao lockfile (Biome
  2.6.8) quando a rede permitir — o teste S3 do baseline só passará após isso.

## 5. Itens que NÃO foram portados (decisão registrada)

- **`?owner=` no feed iCalendar**: a branch implementou filtro por owner com
  RBAC (self/ADMIN/GESTOR); a main removeu o parâmetro de propósito
  (feed iCal passa a ignorá-lo — superfície menor). Recomendo manter a main;
  se o produto quiser o filtro, deve ser reimplementado sobre a main com
  revisão de segurança (vazamento cross-tenant via .ics).
- Filtro owner case-insensitive no UseCases: melhoria marginal, fora do
  escopo do delta funcional.

## 6. Pedidos ao Silas

1. Verificar integridade do delta (§2–§3) — nenhuma duplicação de regra de datas.
2. Revisar a decisão de NÃO portar `?owner=` (alinhar com produto/segurança).
3. **Re-revisão do bloqueio B1:** a correção do `prisma.$transaction` para
   `runInTransaction` está no commit `f6a12560b1` (§3/§4). Aguardando novo
   parecer em `.agents/reviews/`; a única pendência ambiental é o fixture S3
   do baseline (Biome 2.5.14 instalado vs 2.6.8 no lockfile), que exige
   `npm ci` — não relacionado ao código.
4. Confirmar que o serviço legado `activity.service.ts` ainda é o caminho
   ativo (se estiver morto, o delta pode ser descartado sem custo).

## 7. SHA e rastreabilidade

- Commit de recuperação: `65440f69b3` (branch `recovery/agente-45-crm-agenda-20261125`, local — sem push)
- Commit da correção B1 (runInTransaction): `f6a12560b1` (mesma branch, local — sem push)
- Branch original: `agente/45-crm-agenda-onda3` @ `2bf6ffe312aa390da8e36112c964f0ae8318619f`
- Bundle de preservação: `_backups/saneamento-20261124/birthub360-cloneC-unpushed-20261124.bundle`
  (restore-test OK — 152 refs / 6.814 commits)
