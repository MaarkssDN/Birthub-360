# Reconciliação — Roster legado × Ownership "Agente 04"

**Data:** 2026-11-26 · **Missão:** BIRTHUB-SYNC (escopo autorizado)
**Autor:** sessão Devin sob comando de 100 — Catarina

## O conflito

`src/components/AGENTS.md` (regra local, decisão do usuário 2026-11-18)
atribui `CrmBoard.tsx`, `CrmBoardToolbar.tsx` e `src/hooks/useCrmBoard*`
ao **"Agente 04 — CRM e BI"**.

Esse ID é **ambíguo** porque coexistem duas numerações:

| Referência | "Agente 04" é | "Agente 09" é |
|:--|:--|:--|
| Roster legado do bus (`roster.json`, era ~25 agentes) | **CRM e BI** (pipelines, funil, BI) | Mobile (Capacitor/iOS/Android) |
| Governança atual (`AGENTS.md` §3, 131 agentes) | **Téo** — Testes de Integração (Squad 00) | **Silas** — Auditor Independente |

O mesmo ID `09` também colide: no bus legado era Mobile; na governança
atual é Silas. Isso explica a "divergência de 57 agentes" diagnosticada
na ressalva 05 — o roster.json é da arquitetura antiga.

## Reconciliação proposta

1. **Domínio CRM/BI na arquitetura atual = Squad 40** (Ravi/40 coordenador;
   Lívia/42 pipelines, deals e kanban — dono funcional do CrmBoard).
2. O handoff formal da correção `fb6d5f201e` deve ser endereçado ao
   **Squad 40** (coordenador Ravi, CC Lívia/42), não a um "Agente 04"
   literal — que hoje seria Téo (testes), domínio errado.
3. A regra local `src/components/AGENTS.md` deve ser **atualizada pelo
   proprietário/Astra** para citar "Squad 40 — CRM & Receita" em vez do
   ID legado "04". Não editei o arquivo: é governança de outro squad e a
   numeração correta depende de decisão do Agente 00.
4. Roster do bus: manter entradas legadas intocadas até decisão do
   Astra (conforme diagnóstico da ressalva 05); opcionalmente registrar
   Squads 10–90 progressivamente.

## Ação executada

- Handoff formal `.agents/handoffs/squad-100/missao-001-celula-01-piloto.md`
  já aponta a ambiguidade; atualizado para endereçar Squad 40.
- Este documento registra a reconciliação para o Agente 00 arbitrar.
