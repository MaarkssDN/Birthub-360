# Contraste medido — v7

## Ferramenta e cálculo

- **Cálculo:** razão de contraste WCAG 2.2 (luminância relativa, fórmula
  `(L1 + 0,05) / (L2 + 0,05)`), implementada em Python (mesma fórmula usada
  pelo teste automatizado no navegador).
- **Verificação no navegador:** o teste CDP leu `getComputedStyle` de cada
  elemento real da página (cor do texto e cor de fundo efetiva, subindo na
  árvore quando o fundo é transparente) e recalculou a razão — os valores
  da coluna “Medido no navegador” são esses.
- **Critério:** WCAG 2.2 AA — 4,5:1 para texto normal, 3:1 para texto grande
  (≥ 24 px, ou ≥ 18,66 px em negrito). Nenhuma declaração de conformidade
  total é feita aqui (isso exige auditoria); apenas os pares medidos.

## Tokens semânticos (tema claro — variações escuras da paleta oficial)

| Token | Valor claro | Sobre `#F4F7FB` | Sobre `#FFFFFF` |
|---|---|---|---|
| `--acc-cyan` | `#02648F` | 6,07:1 | 6,52:1 |
| `--acc-pink` | `#B81160` | 5,95:1 | 6,39:1 |
| `--acc-gold` | `#6E4B00` | 7,32:1 | 7,87:1 |
| `--acc-iris` | `#4638B8` | 7,76:1 | 8,34:1 |
| `--err` | `#B91C1C` | 6,02:1 | 6,47:1 |
| `--ok-text` | `#15803D` | 4,67:1 | 5,02:1 |
| `--faint` | `#5A678F` | 5,18:1 | — |

No tema escuro os tokens `--acc-*` voltam ao neon canônico
(`#00D4FF`, `#FF2D9B`, `#FFC107`, `#8B7DFF`), que sobre `#0D0D0D` medem
10,98:1 / 5,65:1 / 11,92:1 / 5,99:1.

## Pares medidos no navegador (tema claro, valores reais)

| Elemento | Par | Medido |
|---|---|---|
| `.dor-h` (título) | `#B81160` sobre `#F4F7FB` | 5,95:1 |
| `.agents-h` (título) | `#4638B8` sobre `#F4F7FB` | 7,76:1 |
| `.gov-h` (título) | `#6E4B00` sobre `#F4F7FB` | 7,32:1 |
| `.dojo-h` (título) | `#02648F` sobre `#F4F7FB` | 6,07:1 |
| `.story-h` (título) | `#02648F` sobre `#F4F7FB` | 6,07:1 |
| `.faq-sec h2` | `#02648F` sobre `#F4F7FB` | 6,07:1 |
| `.sim-h` (título) | `#6E4B00` sobre `#F4F7FB` | 7,32:1 |
| `.player-h` (título) | `#02648F` sobre `#F4F7FB` | 6,07:1 |
| `.lead` (subtítulo hero) | `#33406A` sobre `#F4F7FB` | 9,39:1 |
| `.stat .c` (número) | `#02648F` sobre `#FFFFFF` | 6,52:1 |
| `.who.sc` (feed) | `#02648F` sobre `#FFFFFF` | 6,52:1 |
| `.principle.p-cyan h2` | `#02648F` sobre `#F4F7FB` | 6,07:1 |
| `.principle.p-gold h2` | `#6E4B00` sobre `#F4F7FB` | 7,32:1 |
| `.closing h2` | `#B81160` sobre `#F4F7FB` | 5,95:1 |
| `.summary-main strong` | `#02648F` sobre `#F4F7FB` | 6,07:1 |
| `#err-nome` (erro de formulário) | `#B91C1C` sobre `#FFFFFF` | 6,47:1 |
| `.closing h2` — verificado também em 1440 dark | neon sobre escuro | ≥ 5,65:1 |

**Total: 17 pares medidos no navegador, todos ≥ 4,5:1.**

## Antes (v6, tema claro — problema P0)

| Par canônico | Razão |
|---|---|
| `#00D4FF` (cyan) sobre `#F4F7FB` | 1,65:1 |
| `#FFC107` (gold) sobre `#F4F7FB` | 1,52:1 |
| `#8B7DFF` (íris) sobre `#F4F7FB` | 3,02:1 |
| `#FF2D9B` (pink) sobre `#F4F7FB` | 3,20:1 |

## Observações e ressalvas

- **Neon canônico preservado onde o fundo é escuro:** painel do hero no
  tema claro (`#0D1222`), plate do centro de comando e superfícies escuras
  mantêm `#00D4FF` / `#FFC107` / `#8B7DFF` / `#FF2D9B` — sobre `#0D1222`
  medem 10,53:1 / 11,43:1 / 5,75:1; sobre `#10131E`, 10,46:1 / 11,36:1.
- **Placeholder dos inputs** usa `--muted` com `opacity:.7` — contraste
  efetivo abaixo de 4,5:1; placeholders não são texto de leitura obrigatória
  e todos os campos têm `<label>` visível. Registrado como ressalva, não
  como conformidade.
- **`--faint` claro** foi escurecido de `#66739F` (4,33:1) para `#5A678F`
  (5,18:1).
- **Texto de erro no tema claro** usa `#B91C1C` (6,02:1) em vez de `#EF4444`
  (3,50:1); no escuro mantém `#EF4444` (5,16:1 sobre `#0D0D0D`).
