# AGENTS.md — Filas

## Dono

- **Agente 23 — Pina** (Runtime, Filas e Workers): proprietária de `src/lib/queue/**` e `src/workers/**`.
- **Agente 24 — Ivo** (Resiliência, Retries e DLQ): proprietário de `src/lib/queue/dlq/**` e `src/lib/resilience/**`.
- **Coordenação:** **Agente 20 — Ciro** (Coordenador de Backend & Contratos, Squad 20).

(Revisão Agente 00/99, 2026-11-26 — Condição C-4: reconciliado com `.agents/MATRIZ_PROPRIEDADE.md` da Arquitetura 100 Agentes, substituindo a referência legada ao Agente 16.)

Este arquivo governa esta pasta e todas as subpastas.

## Pode alterar

- queue runtime, jobs, retries, backoff e observabilidade de execução.

## Não pode

- Não engolir falha.
- Não executar job cross-tenant.
- Não criar retry infinito.

## Coordenação

- Siga `/AGENTS.md` para conflitos e handoffs.

## Definição de pronto local

- idempotência, timeout, retry e failure state são testados.

## Gate mínimo

- `npx tsc --noEmit`
- `npm run lint`
- testes relevantes ao domínio
- `npm run build`

Não registrar sucesso sem executar o teste correspondente.
