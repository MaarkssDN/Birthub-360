# Handoff 04 → 00 — Dependência de merge: testes de integração stage-transitions exigem o branch do 42

**De:** Agente 04 — Téo · **Para:** Agente 00 — Astra (Coordenador Global)
**Data:** 2026-11-26 · **Branch:** `agente/04-env-isolado-s00`

## Contexto

`tests/integration/crm360-stage-transitions.test.ts` (POS3-04-ENV-IT) cobre o contrato do
handoff `42→04` (commit `6069e6ae3`, branch `agente/42-stage-transitions-s40`). Os asserts
validam o comportamento **corrigido** — na base `1e1ecb76b` os casos cross-funnel, etapa sem
`leadStatus`, data inválida, soft-delete e `convertLead` 409 **falham por design** (são a
prova de regressão).

## Pedido

Garantir a ordem de integração: **`agente/42-stage-transitions-s40` antes de
`agente/04-env-isolado-s00`** (ou rebase do branch do 04 sobre o do 42). Se o contrário
acontecer, a suíte de integração quebra no gate.

## Pendência

Testes ainda não executados (ambiente bloqueado — ver handoff irmão
`04-para-00-ambiente-pg-redis-bloqueado-windows.md`). Após o merge do 42 e com PG/Redis de pé,
rodar o runbook em `.agents/runs/pos3-04-env-it.md` §3 — esperado: 11/11 verdes.
