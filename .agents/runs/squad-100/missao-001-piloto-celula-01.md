# MISSÃO 001-A — Registro da missão-piloto Célula 01

**Orquestradora:** 100 — Catarina · **Data:** 2026-11-25 · **Fase:** 001-A
**Baseline autorizada:** `feat/squad-100-criacao-20261125` @ `c16b008333`

## Missão

Corrigir defeito real e reproduzível: `handleFunnelChange` em
`src/hooks/useCrmBoardUrlParams.ts` substituía todos os query params da URL
(objeto literal), apagando `owner`, `q`, `enrichment`, `temp` ao alternar o
funil Lead/Negócio no board CRM (`/app/crm`, rota viva).

## Fluxo executado

| Etapa | Agente | Evidência |
|:--|:--|:--|
| Despacho da missão | 100 → 101 | Agent Bus msg id=7 (TASK) |
| Investigação | 101 — Rafael | `.agents/runs/squad-100/celula-01/101-rafael-diagnostico-urlparams-20261125.md` — CONFIRMADO, arquivo:linha, proprietário identificado (Agente 04 — CRM e BI) |
| Aprovação de escopo | 100 | Agent Bus msg id=9 (TASK→102) |
| Execução | 102 — Helena | Worktree `D:\Github\birthub-agente-102`, branch `agente/102-celula-01-urlparams`, commit `fb6d5f201e` (+96/−1, 2 arquivos) |
| Validação independente | 103 — Breno | Agent Bus msg id=12 — em andamento |

## Isolamento

- Branch dedicada `agente/102-celula-01-urlparams` a partir de `c16b008333`.
- Worktree separada `D:\Github\birthub-agente-102`; checkout principal
  (`feat/squad-100-criacao-20261125`) não recebeu código de produto.
- `node_modules` da worktree = junction para o checkout principal
  (instalação compartilhada — limitação de ambiente registrada).

## Achados laterais do diagnóstico (não escopo do piloto)

- `pipelineId` não é query param do board (falso positivo da suspeita inicial).
- Achados do reteste 119 (dead code mobile, endpoint `/api/crm/deals/pipeline`,
  `pipelineId=null` em `getBoardLeads`) registrados para backlog — exigem
  handoff aos proprietários (Squad 80/84, Agente 04, dono de crm360).
