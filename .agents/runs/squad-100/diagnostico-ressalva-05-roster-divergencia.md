# Diagnóstico — Ressalva 05: divergência legada do roster do Agent Bus

**Data:** 2026-11-25 · **Missão:** 001-A · **Agente executor:** sessão Devin (sob comando de 100 — Catarina)

## Fatos verificados

`node` sobre `.agents/bus/roster.json`:

- **57 entradas totais** = **26 legadas** (IDs `00,01,01A,02..18,21,22,23,24` —
  arquitetura anterior de ~25 agentes com sufixos `01A/06A/08A`) +
  **31 do Squad 100** (`100`–`130`, adicionadas na MISSÃO 000).
- Zero duplicatas de ID.
- `server.mjs` faz upsert 1:1 do roster.json na tabela `agents` do SQLite
  a cada boot (agora também via `POST /api/reload-roster`).

## Por que "57 agentes"?

O Bus não conhece os 131 agentes da governança (`AGENTS.md` §3). Ele só
conhece o que está em `roster.json`. Os ~74 agentes dos Squads 10–90
(documentados em AGENTS.md e `MATRIZ_PROPRIEDADE.md`) **nunca foram
registrados no catálogo do bus** — o roster.json é um catálogo parcial
legado, não um espelho da governança.

## Distinção conceitual (catálogo × habilitado × executável)

| Camada | Fonte | Tamanho | Significado |
|:--|:--|:--:|:--|
| Catálogo global | `AGENTS.md` §3 | 131 | Todos os agentes documentados/convocáveis por sessão de agente |
| Catálogo do bus | `.agents/bus/roster.json` | 57 | Agentes que o Mission Control registra/exibe |
| Habilitados no bus | roster ∩ missions | 57 | Todos os 57 podem registrar/heartbeat |
| Sessões efetivamente executáveis | invocações reais | ~15 | Apenas agentes cujos prompts foram carregados em sessões reais |

## Origem da divergência

O `roster.json` foi criado na era dos ~25 agentes originais (Squad 00 +
especialistas 01–24 com variantes A). Quando a arquitetura expandiu para
131 agentes (Squads 10–90), o roster do bus **não foi atualizado** — a
governança vive em AGENTS.md/MATRIZ, o bus ficou para trás. O Squad 100
adicionou suas 31 entradas corretamente; não corrigiu a dívida legada.

## Risco e recomendação

- **Não sobrescrever** as 26 entradas legadas sem coordenação com o
  Agente 00 (Astra): IDs como `01A`/`06A`/`08A` podem estar referenciados
  em handoffs históricos e no Mission Control.
- Opções para saneamento futuro (decisão do Agente 00):
  a) Expandir roster.json para os 131 IDs canônicos; ou
  b) Marcar entradas legadas como `legacy: true` e adicionar os IDs
     canônicos faltantes; ou
  c) Documentar roster.json como "catálogo do bus" desacoplado do
     catálogo global — estado atual, semanticamente correto.
- Recomendação: opção (c) agora + registrar a dívida no backlog do
  Squad 100; saneamento com Astra antes da 001-B.
