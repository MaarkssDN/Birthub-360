# Parecer Silas (09) — Auditoria pós-Onda 3

- **Missão:** `AUDIT-POS3-04-44` — entrega 1 de 2
- **Entrega:** `agente/04-env-isolado-s00` @ `1d613fd3261c86d90e83834bb4219066381f048f`
- **Agente:** 04 — Téo (Testes de Integração e Contratos, Squad 00)
- **Worktree auditado:** `C:\Github\Birthub-360-worktrees\squads\squad-00\wt-04-env` (HEAD = SHA auditado, worktree limpo)
- **Data:** 2026-11-26
- **Veredito:** ✅ **APROVADO-COM-CONDICAO**

## 1. Escopo vs ownership

Diff do commit (4 arquivos, +619):

| Arquivo | Ownership | Veredito |
|---|---|---|
| `tests/integration/crm360-stage-transitions.test.ts` (novo, 419 linhas) | Agente 04 — `tests/integration/**` (MATRIZ_PROPRIEDADE) | ✅ dentro do escopo |
| `.agents/runs/pos3-04-env-it.md` | governança compartilhada | ✅ |
| `.agents/handoffs/onda-4/04-para-00-*.md` (2 handoffs) | governança compartilhada | ✅ |

Nada fora do escopo. `src/` e `prisma/` intactos.

## 2. Conteúdo do teste — verificação estática contra a branch do 42

O contrato under test foi conferido linha a linha contra
`agente/42-stage-transitions-s40` (commit `6069e6ae3`, confirmado ancestral da branch via
`git merge-base --is-ancestor`), que é exatamente a dependência declarada no handoff
`04→00` de ordem de merge:

- **`updateLeadStage(organizationId, leadId, stageId, expectedCloseDate?, actorUserId?)`** —
  assinatura confere com as chamadas do teste (`PrismaCrm360Repository.ts` na branch do 42,
  ~linha 407). Guardas verificadas: entity do pipeline ≠ funil do registro → `AppError` 400;
  `stage.leadStatus` nulo → `AppError` 400; `expectedCloseDate` inválida → `AppError` 400;
  `deletedAt: null` em `findFirstOrThrow` → P2025 para soft-deleted (o teste usa
  `rejects.toThrow()` genérico e documenta isso — honesto, não assume AppError).
- **`convertLead`** — `AppError` 409 quando `funnel !== Lead`, antes de qualquer escrita;
  timeline `type: 'conversion'`, `description: 'Lead convertido em negócio'` — strings
  assertadas batem com o código (~linha 551 da branch do 42).
- **Mapeamentos assertados conferem:** `fromPrismaLeadStatus` (`src/lib/enumMap.ts`) mapeia
  `Reuniao_Agendada→'Reunião Agendada'`, `Proposta_Enviada→'Proposta Enviada'`,
  `Nova_Oportunidade→'Nova Oportunidade'`; `LEAD_CLOSING_STATUSES` inclui `'Negócios Perdidos'`
  → `closedAt` setado ao fechar e limpo ao reabrir (ramo `!CLOSED_DEAL_STATUSES` →
  `closedAt = null`).
- **`LeadFieldChange`**: `recordLeadFieldChanges` grava `field: 'expectedCloseAt'`,
  `newValue` em ISO 8601, `source: 'crm360'` — asserts corretos.
- **`LeadStageHistory`**: `recordStageTransition` grava `stageId`/`stageName`/`pipelineId`/
  `enteredAt`/`exitedAt`; asserts de contagem e `exitedAt` coerentes com o comportamento
  (1 entrada ao mover stage inédito; 2 entradas com a 1ª encerrada ao reabrir).
- **Seeds/códigos de etapa**: `LEAD_STAGES` contém `reuniao-agendada`; `DEAL_STAGES` contém
  `proposta-enviada`, `call-visita`, `perdido` (`defaultPipelineStages.ts`).
- **Schema**: todos os models/campos usados existem (`Lead.funnel/status/amount/expectedCloseAt/
  closedAt/pipelineStageId/deletedAt/deletedBy/deleteReason`, `CrmPipelineStage` com defaults
  para `color`/`sortOrder`/`isWon`/`isLost` — o `create` do teste é válido,
  `@@unique([pipelineId, code])` não colide pois o código custom carrega `RUN_ID`;
  `TimelineEvent.lead` é `onDelete: Restrict` — a ordem de cleanup do `afterEach`
  (timelineEvent → fieldChange → stageHistory → dealClosureEvent → note → lead → contact →
  company → stages custom) está correta; `Note.lead` é Cascade mas é deletado antes por higiene).
- **Padrão de harness**: `asOrg`/`withRlsBypass` via `requestContext`, `RUN_ID`/`ORG` isolados,
  `ensureDefaultPipelines` real — idêntico a `tests/integration/dealClosureGate.test.ts`
  (mesmos imports `../../src/lib/prisma`, `../../src/lib/async-context`,
  `StripeChargeAdapter` sem args, `AppError.statusCode`). Isolamento por tenant correto.
- **Dependência do 42 é real e declarada**: na base `1e1ecb76b` os casos 4–9 falhariam por
  design (sem as guardas). O comentário do arquivo e o handoff `04→00` documentam a ordem de
  merge obrigatória — sem falso verde possível.

## 3. Achados

1. **[Baixa — corrigir] Contagem de testes imprecisa.** O relatório `.agents/runs/pos3-04-env-it.md`
   e o handoff dizem "9 testes"/"esperado: 9/9 verdes", mas o arquivo contém **11 blocos `it`**
   (3 + 5 + 3; a tabela do relatório agrupa 3 cenários de `convertLead` na linha 9). O vitest
   reportará 11 testes. Não é falso verde — é subdeclaração de cobertura — mas a contagem deve
   ser corrigida para o relatório ficar verdadeiro.
2. **[Informativa] Risco de flake teórico:** asserts de `history[0]`/`history[1]` dependem de
   ordenação por `enteredAt`; timestamps vêm de `new Date()` por transação sequencial, então na
   prática são distintos — mesmo padrão já usado na suíte. Sem ação.
3. **[Confirmado] Honestidade de status:** o relatório declara explicitamente
   `BLOQUEADO-POR-AMBIENTE`, "0 testes executados", sem claim de verde; evidências de
   `docker.exe` bloqueado por App Control, portas 5434/6379/5432/7701 fechadas e
   `node_modules` oco são plausíveis e consistentes com o estado dos worktrees. Runbook §3 é
   coerente com `scripts/test/prepare-integration-env.js` e a trava `assertTestDatabaseSafety`
   (sufixo `_test` respeitado em `pos3_04_stage_transitions_test`).

## 4. Condições para aprovação plena

1. Corrigir a contagem "9 testes" → 11 `it` (3 describes) em `.agents/runs/pos3-04-env-it.md`
   e no handoff `04-para-00-stage-transitions-dependencia-merge-42.md` ("9/9" → "11/11").
2. Manter a ordem de merge já handoffada: `agente/42-stage-transitions-s40` **antes** de
   `agente/04-env-isolado-s00`, e só executar a suíte quando PG/Redis estiverem de pé
   (runbook §3 ou CI com service containers). Resultado real deve substituir o status
   BLOQUEADO-POR-AMBIENTE.

## 5. Sumário

Escopo limpo, asserts verificados contra a implementação real da branch do 42, harness
consistente com o padrão canônico, bloqueio ambiental honestamente reportado. Aprovado com a
condição documental acima — nenhuma correção de código necessária.
