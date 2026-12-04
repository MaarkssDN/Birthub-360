# Run — Agente 60 (Aurora): hotspots Squad 60 (design-system + workflowRuntimeService)

- **Data:** 2026-11-24
- **Runtime:** Devin (subagente)
- **Branch:** integracao/onda-design-premium (working tree compartilhado, sem commits — conforme missão)
- **Missão:** handoff `.agents/handoffs/consolidacao-20261124/00-para-60-hotspots-squad60.md` —
  reduzir 2 arquivos abaixo do limite canônico (1000 linhas) antes do vencimento das exceções
  (30/11/2026), sem mudança de comportamento.

## Propriedade verificada

- `src/features/voice-hub/components/design-system/index.tsx` → Agente 65 (Lena),
  `src/features/voice-hub/components/**` (`.agents/MATRIZ_PROPRIEDADE.md` linha 97).
- `src/lib/voice-hub/services/workflowRuntimeService.ts` → Agente 60 (backend legado
  `src/lib/voice-hub/**`, ordem humana 2026-11-24; handoff atribuía ao 61 por engano de
  mapeamento — a matriz dá `src/lib/voice-hub/**` ao 60).
- Como coordenador do Squad 60, a execução abrangeu os dois caminhos.

## Alterações

### design-system (1098 → 634 linhas)

Split por categoria em sibling files, com re-export via barrel (`export *`) preservando a API:

- `index.tsx` (634): primitivos base (Button, Input, Textarea, Checkbox, Switch, Select, Badge,
  Card, Skeleton, EmptyState, Alert, Spinner, Progress, Avatar, BirthubLogo) + re-exports.
- `tabs.tsx` (127): `Tabs`, `Breadcrumb`.
- `table.tsx` (86): `Table`, `TableHead`, `TableRow`, `TableCell`.
- `modal.tsx` (123): `Modal` (+ `FOCUSABLE_SELECTOR` movido junto).
- `feedback.tsx` (139): `Timeline`, `Tooltip`, `Toast`/`useToast`/`ToastContainer`.

### workflowRuntimeService (1436 → 551 linhas)

Split em 3 módulos, API pública preservada via re-exports explícitos:

- `workflowRuntimeShared.ts` (413): tipos (`WorkflowRuntimeState`, `PreparedWorkflowTurn`,
  `VoiceOverride`, `TransferDetails`, `WorkflowNode`, etc.), constantes `__runtime*`, helpers
  puros (asString/asNumber/renderTemplate/selectHandle/...), resolução de voice/transfer/provider,
  `compileNodes`/`compileEdges`.
- `workflowRuntimeNodes.ts` (574): `validateRuntimeCompatibility`, executores de nó
  (memory/condition/switch/knowledge/tool/voice/human_handoff), `executeToolNodeAsync`,
  `advanceDeterministicNode`, `hasResolvableTransfer`, `skipUnresolvableHumanHandoff`.
- `workflowRuntimeService.ts` (551): walkers (`advanceUntilInteraction`/`Async`),
  `initializeWorkflowRuntime`, `prepareWorkflowTurn`, `resumeAfterTool`,
  `getWorkflowOpeningQuestion` + re-exports dos tipos/funções movidos.

### docs/architecture/HOTSPOT_EXCEPTIONS.md

- Removidos os 2 blocos de exceção (design-system 1200, workflowRuntimeService 1500).
- Adicionada nota em "Débito conhecido" registrando a resolução (ambos < 700 linhas).

## Gates

- `npm run check:hotspots` (via `node --experimental-strip-types`, pois `npm ci` está em
  andamento no working tree): **PASS** — "2058 arquivo(s) verificado(s), 0 acima de 1000 linhas
  sem exceção válida". Nenhum dos 2 arquivos aparece nem no warning (>700).
- `npm run typecheck`: executado antes da reinstalação do node_modules — 566 erros
  **pré-existentes** de ambiente (@prisma/client não gerado, deps nativas ausentes); zero erros
  nos arquivos alterados. `src/lib/voice-hub/**` é excluído do tsconfig (não coberto por tsc).
- `npm run lint` (biome) e `vitest` (knowledgeTool.test.ts + index.test.tsx): **pendentes** —
  `npm ci` em andamento no working tree (node_modules reconstruído ~23:19–23:5x); binários
  (tsx, vitest, biome) ainda placeholders de 0 bytes no momento do registro.

## Pendências

- Reexecutar `npm run lint` e testes de voice-hub quando o install concluir.
- Submeter SHA ao Agente 09 (Silas) antes de integrar (auditoria independente obrigatória).
