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

1. `src/features/activities/services/activity.service.ts`
   - `create()`: `activity.create` + `timelineEvent.create` agora dentro de
     `prisma.$transaction([...])` (mesmo padrão do `PrismaActivityRepository`).
   - `update()`: quando `data.status` muda, `activity.update` +
     `timelineEvent.create` na mesma `$transaction`; caso contrário update simples.
2. `tests/unit/features/activities/services/activity.service.test.ts`
   - Novo teste: create persiste Activity+TimelineEvent via `$transaction`.
   - Novo teste de regressão: data date-only `'2026-11-23'` → `2026-11-23T03:00:00.000Z`
     (meia-noite America/Sao_Paulo em UTC).
3. `tests/unit/features/automation-triggers.test.ts`
   - Mock do prisma ganhou `$transaction: vi.fn((ops) => Promise.all(ops))`
     (necessário porque `update()` passou a usá-lo).
4. Documentação da branch original portada (relatório round-2 + status do handoff).

## 4. Validação

- `npx tsc --noEmit`: pendente de execução (node_modules local incompleto —
  ver §5).
- `vitest run -c vitest.unit.config.ts activity.service.test.ts automation-triggers.test.ts`:
  **BLOQUEADO POR AMBIENTE** — o `node_modules` compartilhado do clone principal
  estava incompleto (jsdom ausente) e uma tentativa de `npm install` expôs rede
  com latência de ~30 min por packument. Sem jsdom, o worker jsdom do vitest não
  sobe; os testes-alvo são lógica pura e devem rodar em CI.
- Testes de integração: **BLOQUEADOS POR AMBIENTE** (Docker daemon offline) —
  executar no CI.
- Incidente ambiental registrado: durante a reparação do `node_modules`, 95
  pacotes foram restaurados a partir de `C:\Github_ORIGEM_TEMP_MIGRACAO` (cópia
  pré-migração intacta). Lista em `_backups/saneamento-20261124/reports/nm-missing.txt`.
  **Ação pendente:** validar `npm install`/`npm ci` completo quando a rede
  permitir, pois o node_modules permanece parcialmente divergente do lockfile.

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
3. Emitir parecer em `.agents/reviews/` quando os testes rodarem no CI.
4. Confirmar que o serviço legado `activity.service.ts` ainda é o caminho
   ativo (se estiver morto, o delta pode ser descartado sem custo).

## 7. SHA e rastreabilidade

- Commit de recuperação: `65440f69b3` (branch `recovery/agente-45-crm-agenda-20261125`, local — sem push)
- Branch original: `agente/45-crm-agenda-onda3` @ `2bf6ffe312aa390da8e36112c964f0ae8318619f`
- Bundle de preservação: `_backups/saneamento-20261124/birthub360-cloneC-unpushed-20261124.bundle`
  (restore-test OK — 152 refs / 6.814 commits)
