# DESPACHO 09 — DECISÃO DE MERGE: `agente/45-crm-agenda-onda3`

- **Origem:** Agente 00 (Astra) — continuação da operação de saneamento 2026-11-24
- **Destino:** **Agente 45 — Otto** (Tarefas, Agendas e Atividades — dono do domínio `src/features/activities/**` e `src/features/crm/tasks/**`)
- **Cópia de governança:** Agente 09 — Silas (auditoria independente obrigatória antes de qualquer merge em `main`, AGENTS.md §40)
- **Prioridade:** P1 — única branch com delta real ainda não integrado
- **Branch de trabalho:** `integration/saneamento-20261124` (PR #540, já pushed)
- **Branch fonte:** `agente/45-crm-agenda-onda3` (8 commits, ~651 inserções, já publicada em `origin`)

## Contexto

A operação de saneamento publicou 100% dos commits dos clones C:/D: e integrou 33 branches em `integration/saneamento-20261124` (PR #540). Duas branches ficaram de fora:

1. `agente/00-onda1-bloqueadores-p0` — **descartada da integração** por ser duplicata integral do PR #485 (main é mais nova, contém hardening ONDA3-97-RBAC). Sem ação.
2. **`agente/45-crm-agenda-onda3` — aguarda SUA decisão.** O merge automático gerou **29 blocos de conflito em 6 arquivos**, todos no módulo de activities que você domina.

## O que a branch contém (delta real ausente da main)

| Arquivo | Conteúdo |
|---|---|
| `src/features/crm/tasks/calendar.utils.ts` + teste | `normalizeActivityDateToUtcIso`, `civilDayRange`, `civilDateKey` (NOVOS — main não tem) |
| `src/features/activities/infra/leadScopeGuard.ts` | NOVO — validação leadId contra tenant |
| `activity.service.ts` (+138), `ActivityUseCases.ts`, `ActivityController.ts`, `PrismaActivityRepository.ts`, `ActivityList.tsx` | fixes: soft delete, transação única, data UTC, `?date=` por dia civil, feed.ics restrito a self/gestor, fix off-by-one de fuso |
| `ActivityController.test.ts` (+95), `calendar.utils.test.ts` (+67), `activity.service.test.ts` (+81), `automation-triggers.test.ts` (+3) | cobertura nova |
| `.agents/runs/onda-3/45-*` | handoffs e relatório round2 do próprio Agente 45 |

## O conflito semântico central (decisão sua)

Em `ActivityController.ts` (feed iCal):
- **main (HEAD):** removeu o parâmetro `?owner=` por completo — feed sempre do próprio usuário (correção mais estrita do IDOR, handoff 45 item 4).
- **sua branch:** implementou `?owner=` com regra self/ADMIN/GESTOR (permite gestor exportar agenda da equipe).

**Pergunta para você:** a main deve manter a versão estrita (sem `owner`) ou adotar sua versão com RBAC? Sua branch também toca soft delete/tenant guards que a main já implementou por outro caminho (onda-2/PR #504) — parte do delta pode já estar coberta.

## Arquivos em conflito (merge abortado, nada quebrado)

```
src/features/activities/application/ActivityUseCases.ts      (2 blocos)
src/features/activities/components/ActivityList.tsx          (6 blocos)
src/features/activities/infra/PrismaActivityRepository.ts    (8 blocos)
src/features/activities/presentation/ActivityController.ts   (1 bloco)
src/features/activities/services/activity.service.ts         (7 blocos)
tests/unit/features/activities/services/activity.service.test.ts (5 blocos)
```

## Entregável esperado

1. Decisão registrada: mergear / mergear-parcial / descartar-com-justificativa para cada arquivo.
2. Se mergear: resolução dos conflitos em worktree próprio sobre `integration/saneamento-20261124`, `npx tsc --noEmit` + testes do domínio verdes, push da branch de integração.
3. Handoff de volta ao Agente 00 com SHAs e evidências.
4. Encaminhar a Silas para parecer antes de pedir merge do PR #540 (ou PR dedicado se preferir isolar).

## Estado de segurança

- Nada foi perdido: branch completa em `origin/agente/45-crm-agenda-onda3`.
- `integration/saneamento-20261124` está íntegra (merge da sua branch foi abortado antes do commit).
- Não executar merge direto em `main` — somente via PR + parecer Silas.
