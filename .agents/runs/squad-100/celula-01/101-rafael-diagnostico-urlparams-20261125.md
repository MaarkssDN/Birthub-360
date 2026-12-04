# Diagnóstico — Agente 101 · Rafael (Célula 01 · Investigador)

**Missão:** TASK da 100 — Catarina (Agent Bus msg id=7) — investigar `src/hooks/useCrmBoardUrlParams.ts`.
**Data:** 2026-11-25 · **Branch auditada:** `feat/squad-100-criacao-20261125` · **Modo:** somente leitura.

## Veredito: CONFIRMADO

`handleFunnelChange` (`src/hooks/useCrmBoardUrlParams.ts:32`) chama
`setSearchParams(next === 'Lead' ? {} : { funnel: next })` — objeto literal
substitui TODOS os query params. Apaga `owner`, `q`, `enrichment`, `temp`
(único param que deveria sair é `lead`, para fechar o drawer — comentário l.30).

Todos os demais handlers do arquivo usam forma funcional preservadora
`(prev) => new URLSearchParams(prev)` (linhas 61-70, 76-85, 91-100, 106-115,
120-130). `handleApplySavedView` (l.45-54) também reconstrói a URL, mas é
intencional e documentado.

## Impacto

Consumidor: `src/components/CrmBoard.tsx:573-581` → `CrmBoardHeader` →
`CrmBoardToolbar.tsx`. Params lidos em CrmBoard.tsx: funnel(:146), lead(:194),
owner(:207), q(:208), enrichment(:209), temp(:210). Rota viva `/app/crm`.

Cenário: usuário com `?funnel=Negocio&owner=X&q=acme&temp=Quente&lead=Y`
clica "Leads" → URL vira `/app/crm` pura. Perde todos os filtros;
`replace:true` impede recuperação via Voltar. Perda de estado de UI — P2.

## Nuance (correção à suspeita original)

`pipelineId` NÃO é query param deste board (zero ocorrências em
src/components e src/hooks como param de URL) — falso positivo da missão.

## Cobertura de testes

Nenhum teste cobre o hook nem o toggle de funil com filtros ativos
(`tests/unit/components/CrmBoardToolbar.test.tsx` mocka o handler;
`tests/e2e/crm-kanban.spec.ts` não alterna funil com filtros).

## Proprietário

`src/components/AGENTS.md`: "`CrmBoard.tsx`, `CrmBoardToolbar.tsx` e hooks
relacionados (`src/hooks/useCrmBoard*`) → Agente 04 — CRM e BI".
Edição pelo Squad 100 exige missão autorizada ou handoff do proprietário.

## Escopo proposto ao Executor 102

Em `useCrmBoardUrlParams.ts` l.32: trocar para forma funcional —
`(prev) => { const p = new URLSearchParams(prev); p.delete('lead');
next==='Lead' ? p.delete('funnel') : p.set('funnel', next); return p; }`
com `{ replace: true }`. Preservar early-return de `funnelProp`.
Adicionar teste unitário do hook (toggle preserva params, remove `lead`,
`funnelProp` bloqueia escrita).

## Pendências registradas

- Confirmar via git log se é regressão da refatoração Onda 3 ou dívida prévia.
- Handoff formal ao Agente 04 (CRM e BI) após a correção.
