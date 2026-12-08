# Matriz de tons — v8 (Birth Hub 360 — Landing Refatorada)

Data: 2026-12-06. Base: v7 intacta. Fundos medidos: claro `#F4F7FB`
(`--bg` claro), escuro `#0D0D0D` (`--bg` escuro); cartões claros `#FFFFFF`,
cartões escuros `#12151F` (`--surface`). Critério WCAG 2.2 AA: texto normal
≥ 4,5:1; texto grande ≥ 3:1. Nenhum título branco ou preto.

Medição: `medir-contraste.js` (fórmula WCAG, cores nominais) + verificação
no navegador via `teste-cdp.mjs` (`getComputedStyle` por elemento, fundo
efetivo medido). Os valores abaixo são os medidos no navegador.

## Cores do h1 (tema claro — escurecidas; tema escuro — neons originais)

| Linha | Claro (palavra + tag) | Contraste claro | Escuro (neon original) | Contraste escuro |
|---|---|---|---|---|
| 1 — Dados / que conectam. | `#007A99` | **4,61:1** | `#00D4FF` | **10,98:1** |
| 2 — Inteligência / que decide. | `#5B4EDB` | **5,49:1** | `#8B7DFF` | **5,99:1** |
| 3 — Execução / que acontece. | `#8A5E00` | **5,31:1** | `#FFC107` | **11,92:1** |

Palavra e tag usam a mesma cor em cada linha (a tag deixou de ter a pílula
translúcida com neon claro). O sublinhado de "Execução" usa o mesmo
dourado escurecido no claro.

Candidatos descartados na medição (texto normal 14–18 px, mínimo 4,5:1):
`#0284A8` (ciano) = 4,01:1 — REPROVADO; `#9A6A00` (dourado) = 4,41:1 —
REPROVADO. Escolhidos `#007A99` (4,61:1) e `#8A5E00` (5,31:1).

No tema claro o `h1` não tem mais painel: sem `background`, sem borda, sem
sombra, sem padding. O painel escuro fica só para o centro de comando
(`.plate`), que continua sendo o elemento escuro de destaque da primeira
tela. Padding do hero no claro reduzido para 34 px / 48 px.

## Matriz por seção (ordem da página)

Regra: nenhuma seção repete a combinação (h2 + subtítulo) da seção
vizinha; h2 de seções adjacentes nunca repetem a cor; subtítulo nunca
repete a cor do h2 da própria seção nem do subtítulo vizinho.

| # | Seção | h2 | Subtítulo | h2 claro | h2 escuro | sub claro | sub escuro |
|---|---|---|---|---|---|---|---|
| 1 | Hero (h1) | ciano / íris / dourado | — | 4,61 / 5,49 / 5,31 | 10,98 / 5,99 / 11,92 | — | — |
| 2 | Princípios (3 cartões) | ciano / íris / dourado | texto `--muted` | 6,07 / 7,76 / 7,32 | 10,98 / 5,99 / 11,92 | — | — |
| 3 | Dor | rosa | ciano | **5,95** | **5,65** | 6,07 | 10,98 |
| 4 | Agentes | íris | dourado | **7,76** | **5,99** | 7,32 | 11,92 |
| 5 | Vídeo (enxame) | ciano | íris | **6,07** | **10,98** | 7,76 | 5,99 |
| 6 | Governança | dourado | ciano | **7,32** | **11,92** | 6,07 | 10,98 |
| 7 | Dojo | rosa | dourado | **5,95** | **5,65** | 7,32 | 11,92 |
| 8 | Papéis | íris | — (h3 por papel) | **7,76** | **5,99** | — | — |
| 9 | Simulador | dourado | íris | **7,32** | **11,92** | 7,76 | 5,99 |
| 10 | Módulos | rosa (título) | h3 Pilares ciano / Complementares dourado | **5,95** | **5,65** | 6,07 / 7,32 | 10,98 / 11,92 |
| 11 | História (Ana) | ciano (spans ciano + rosa) | dourado | **6,07** | **10,98** | 7,32 | 11,92 |
| 12 | FAQ | íris | ciano | **7,76** | **5,99** | 6,07 | 10,98 |
| 13 | Demonstração (form) | rosa | íris | **5,95** | **5,65** | 7,76 | 5,99 |
| 14 | Encerramento | dourado | ciano (texto) | **7,32** | **11,92** | 6,07 | 10,98 |

Sequência de h2: rosa → íris → ciano → dourado → rosa → íris → dourado →
rosa → ciano → íris → rosa → dourado (sem repetição entre vizinhos).
Sequência de subtítulos: ciano → dourado → íris → ciano → dourado →
íris → dourado → ciano → íris → ciano (sem repetição entre vizinhos).

## h3 e títulos internos

| Elemento | Cor | Claro | Escuro |
|---|---|---|---|
| Governança — Trilha de auditoria | ciano | 6,52:1 | 10,29:1 |
| Governança — RLS multi-tenant | rosa | 6,39:1 | 5,29:1 |
| Governança — LGPD nativa | dourado | 7,87:1 | 11,18:1 |
| Papéis — SDR / BDR | ciano | 6,52:1 | 10,29:1 |
| Papéis — Closer | íris | 8,34:1 | 5,62:1 |
| Papéis — Gestão / Founder | dourado | 7,87:1 | 11,18:1 |
| Módulos — Pilares operacionais | ciano | 6,07:1 | 10,98:1 |
| Módulos — Complementares | dourado | 7,32:1 | 11,92:1 |
| Módulos — painel de detalhe | ciano | 6,07:1 | 10,98:1 |
| Centro de comando — Oportunidade #1042 | ciano (sobre painel escuro) | — | 10,53:1 |
| Copiloto IA (h3, sobre painel escuro) | `#C7BEFF` | — | 10,86:1* |

\* Contraste nominal (fórmula WCAG) de `#C7BEFF` sobre `#0D1222`, medido
agora; inalterado na v8.

Mantidos sem alteração (dentro do painel escuro, que é escuro nos dois
temas): `h2` da oportunidade, `h3` do Copiloto IA, `h3` do painel de
módulo (ciano), estatísticas e selos do centro de comando.

## Resultado

Todos os pares medidos passam em WCAG 2.2 AA nos dois temas: 39 pares no
claro e 39 no escuro via `getComputedStyle` (suíte CDP, ver
`TESTES-V8.md`), além de 36 pares nominais em `medir-contraste.js`
(34 PASS; 2 candidatos descartados antes de aplicar). Nenhum título
branco (`#FFFFFF`) ou preto (`#000000`): o tom mais claro usado em título
é o rosa neon `#FF2D9B` no escuro (5,65:1) e o mais escuro é o azul
`#19234A` apenas em texto de corpo, não em título.
