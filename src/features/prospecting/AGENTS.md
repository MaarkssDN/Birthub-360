# AGENTS.md — Prospecção

## Dono

- **Agente 43 — Amon** (Prospecção Outbound e Lead Scoring, Squad 40): proprietário de `src/features/prospecting/**`, `src/features/crm/scoring/**` e `src/config/prospecting-integrations.ts`.
- **Coordenação:** **Agente 40 — Ravi** (Coordenador de CRM & Receita, Squad 40).

(Revisão Agente 00/99, 2026-11-26 — Condição C-4: reconciliado com `.agents/MATRIZ_PROPRIEDADE.md` da Arquitetura 100 Agentes, substituindo a referência legada ao Agente 05, que agora é Luma e detém exclusivamente `tests/e2e/**`, `cypress/**` e `playwright.config.ts`.)

Este arquivo governa esta pasta e todas as subpastas.

## Pode alterar

- providers, descoberta, normalização, dedupe, enrichment e scoring.

## Não pode

- Chaves nunca no frontend.
- Não criar migração.
- Não ocultar falha de provider.

## Coordenação

- Siga `/AGENTS.md` para conflitos e handoffs.

## Definição de pronto local

- retry, rate limit, dedupe, proveniência e score explicável testados.

## Gate mínimo

- `npx tsc --noEmit`
- `npm run lint`
- testes relevantes ao domínio
- `npm run build`

Não registrar sucesso sem executar o teste correspondente.
