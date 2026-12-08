# Relatório de execução — Landing Birth Hub 360° v9.1

Executor: subagente executor da v9.1 · Data: 2026-12-07
Base: cópia de trabalho `~/workspace/Birth-Hub-360-Landing-v9.1/` (extraída da
v9; `index.html` conferido idêntico à v9 antes de qualquer edição).
Escopo cumprido: SÓ os dois ajustes abaixo. Não foram tocados v9, v8, v7, v6,
`~/workspace/Birthub-360-study/` nem o repo oficial. O formulário NÃO foi
conectado a nenhum destinatário/endpoint. O vídeo de 45–60 s NÃO foi
produzido. Headline, matriz de tons, CTA, formulário mailto, simulador,
sandbox e vídeo de 10 s estão intactos.

## 1. O que mudou — diff completo contra a v9

`diff -rq` entre as árvores v9 e v9.1: só `index.html` e `README.md` diferem,
mais a pasta nova `evidencias/v9.1/`. Nenhum asset foi alterado
(`assets/brand/` com mtimes originais de 01:41).

SHA-256 do `index.html`:
- v9: `130fcb46d446bd9dd3be943fe3e129a4d13720cbe50c3ee3604ec45441ed312e`
- v9.1: `9958772d3e6b46bee612d91518ad29d3b60a85e084d6631192b88c3cbbd9c824`

```diff
74a75,86
> @media(min-width:600px){
>   /* v9.1: no claro (tema padrão) o desktop volta à composição da v8 — símbolo + nome legível — e a assinatura horizontal fica só para o escuro. Faixa 600–767 px: a largura não comporta a marca ampliada junto com a navegação (442 px), então usa-se a composição compacta (símbolo 32 px, nome 16 px, gap 10 px). */
>   html[data-theme="light"] .brand{font-size:16px;gap:10px}
>   html[data-theme="light"] .brand .brand-symbol{display:block;width:32px;height:32px}
>   html[data-theme="light"] .brand .brand-logo{display:none}
>   html[data-theme="light"] .brand .brand-name{display:inline;white-space:nowrap} /* v9.1: o nome nunca quebra de linha — sem nowrap o flex espremia a marca nas larguras intermediárias e o nome partia em duas linhas */
> }
> @media(min-width:768px){
>   /* v9.1: a partir de 768 px cabe a marca ampliada em relação à v8 (símbolo 36→46 px, nome 18→21 px, gap 12→14 px), com folga para a navegação (≥42 px) e sem corte, sobreposição ou rolagem horizontal. A 700 px a marca ampliada encostaria na navegação (folga 0 px), por isso a faixa 600–767 px usa a composição compacta. */
>   html[data-theme="light"] .brand{font-size:21px;gap:14px}
>   html[data-theme="light"] .brand .brand-symbol{width:46px;height:46px}
> }
236c248
< .dojo-visual::before{content:"";position:absolute;inset:0;background:radial-gradient(400px 300px at 80% 0%,rgba(139,125,255,.12),transparent 60%)}
---
> .dojo-visual::before{content:"";position:absolute;inset:0;background:radial-gradient(400px 300px at 80% 0%,rgba(139,125,255,.12),transparent 60%);pointer-events:none} /* v9.1: o ::before cobria o widget e interceptava cliques reais; só ele perde eventos de ponteiro */
```

Linha a linha:
- **Linhas 75–86 (novas), Ajuste 1:** dois blocos `@media(min-width:…)` com
  regras `html[data-theme="light"] .brand …` — a troca é só por CSS, por tema
  e por breakpoint. Nada no HTML foi alterado.
  - 600–767 px, claro: símbolo 32×32 px, nome 16 px, gap 10 px, assinatura
    oculta, nome em linha única (`white-space:nowrap`).
  - ≥768 px, claro: símbolo 46×46 px, nome 21 px, gap 14 px (v8: 36 px /
    18 px / 12 px — aumento proporcional).
  - Escuro (qualquer largura ≥600 px): regras-base da v9 continuam valendo —
    assinatura horizontal ~163×44 px exibida, símbolo e nome ocultos.
  - ≤599 px: o bloco mobile da v9 continua valendo nos dois temas (símbolo
    30 px + nome), sem alteração.
- **Linha 248 (ex-236), Ajuste 2:** acréscimo de `pointer-events:none`
  **somente** em `.dojo-visual::before`. Nenhuma outra regra do Dojo e
  nenhum JS foram alterados.

## 2. Verificação do cabeçalho

Método: pasta servida por HTTP local (`python3 -m http.server 8125`);
Chromium headless `~/.cache/ms-playwright/chromium-1248/chrome-linux/chrome`
via CDP sem dependências (script `teste-v91-cdp.mjs`, nesta pasta). Tema
fixado por `localStorage birthhub_theme` + reload. Medidas por
`getBoundingClientRect` + `getComputedStyle`; contraste WCAG calculado no
navegador a partir das cores computadas. Zero erros de console, zero
exceções em todas as rodadas.

### 2.1 Medidas (tema claro)

| Largura | Símbolo | Nome (largura × fonte) | Logo | Marca total | Folga p/ navegação | Rolagem horiz. |
|---|---|---|---|---|---|---|
| 1440 px | 46×46, visível | 154,97 px × 21 px, 1 linha | oculta | 214,97 × 46 px | 653,45 px | não |
| 1024 px | 46×46, visível | 154,97 px × 21 px, 1 linha | oculta | 214,97 × 46 px | 274,89 px | não |
| 768 px | 46×46, visível | 154,97 px × 21 px, 1 linha | oculta | 214,97 × 46 px | 41,95 px | não |
| 700 px | 32×32, visível | 118,08 px × 16 px, 1 linha | oculta | 160,08 × 44 px | 34,94 px | não |
| 640 px | 32×32, visível | 118,08 px × 16 px, 1 linha | oculta | 160,08 × 44 px | 0 px (encosta, sem sobrepor) | não |
| 622 px | 32×32, visível | 118,08 px × 16 px, 1 linha | oculta | 160,08 × 44 px | 0 px | **sim, 8 px (ver §2.4)** |
| 601 px | 32×32, visível | 118,08 px × 16 px, 1 linha | oculta | 160,08 × 44 px | 0 px | **sim, 28 px (ver §2.4)** |
| 390 px | 30×30, visível | 118,08 px × 16 px, 1 linha | oculta | 156,08 × 44 px | 55,58 px | não |

### 2.2 Medidas (tema escuro — inalterado em relação à v9)

| Largura | Símbolo | Nome | Logo | Marca total | Folga p/ navegação | Rolagem horiz. |
|---|---|---|---|---|---|---|
| 1440 px | oculto | oculto | 162,59 × 44 px, visível | 162,59 × 44 px | 705,83 px | não |
| 1024 px | oculto | oculto | 162,59 × 44 px, visível | 162,59 × 44 px | 327,27 px | não |
| 768 px | oculto | oculto | 162,59 × 44 px, visível | 162,59 × 44 px | 94,33 px | não |
| 700 px | oculto | oculto | 162,59 × 44 px, visível | 162,59 × 44 px | 32,42 px | não |
| 640 px | oculto | oculto | 162,59 × 44 px, visível | 162,59 × 44 px | 0 px | não |
| 622 px | oculto | oculto | 162,59 × 44 px, visível | 162,59 × 44 px | 0 px | **sim, 11 px (ver §2.4)** |
| 601 px | oculto | oculto | 162,59 × 44 px, visível | 162,59 × 44 px | 0 px | **sim, 31 px (ver §2.4)** |
| 390 px | 30×30, visível | 118,08 px × 16 px, 1 linha | oculta | 156,08 × 44 px | 55,58 px | não |

Em todos os cenários: marca dentro do cabeçalho na vertical (76 px desktop /
62 px mobile), sem corte e sem sobreposição com a navegação. O nome está em
uma só linha em todas as larguras (checagem `singleLine=true` em todos os
cenários do `resultados-v91.json`).

### 2.3 Contraste do nome no claro e nome acessível único

- Nome `Birth Hub` (`var(--text)` `#33406A` sobre `#F4F7FB`): **9,39:1**.
- `360°` em negrito (`#B81160` sobre `#F4F7FB`): **5,95:1**.
- Ambos ≥4,5:1 (WCAG 2.2 AA). No mobile escuro o nome mede 12,69:1
  (e o `360°`, 5,65:1).
- Nome acessível do link da marca: **único** em todos os cenários —
  `aria-label="Birth Hub 360° — início"` (1 ocorrência de
  `.brand[aria-label]`), sem atributo `title` no link e sem `title` /
  `aria-label` em nenhum filho. Os SVGs seguem com `alt=""` (decorativos),
  sem edição dos arquivos.

### 2.4 Ressalva medida: rolagem horizontal a 601–622 px (pré-existente na v9)

A 601–622 px há rolagem horizontal nos DOIS temas: a navegação mede 442 px
fixos e, somada à marca + padding de 4,5%, já excede a largura da janela.
Isso existe na v9 sem nenhuma alteração minha — no escuro (logo da v9,
intocado) o `scrollWidth` é 632–633 px; no claro da v9.1 é 629–630 px, ou
seja, a v9.1 fica ligeiramente abaixo da v9 nas mesmas larguras. Nenhuma
largura que cabia na v9 deixou de caber na v9.1. Corrigir isso exigiria
mexer na navegação (fora do escopo dos dois ajustes).

Decisões de dimensionamento registradas: a marca ampliada (46/21/14) começa
em 768 px, não em 700 px, porque a 700 px ela encostaria na navegação
(folga 0 px — medido na primeira versão do CSS, antes do ajuste do
breakpoint). Na faixa 600–767 px a composição compacta (32/16/10) mantém
folga ≥34,94 px até 700 px; a 640 px a folga é 0 px (o link de navegação
tem 12 px de padding interno, então visualmente há respiro — ver
`header-640-light.png`). O `white-space:nowrap` no nome foi necessário
porque, sem ele, o flex espremia a marca nas larguras intermediárias e o
nome partia em duas linhas (observado na primeira rodada: nome com 135,02 px
a 700 px e 98,42 px a 640 px, em duas linhas).

## 3. Verificação do Dojo (clique real de mouse)

Método: CDP `Input.dispatchMouseEvent` (`mousePressed` + `mouseReleased`
no centro do botão, coordenadas de `getBoundingClientRect` medidas
imediatamente antes do disparo). **Nunca** `.click()` dentro da página.
`elementFromPoint` no centro de cada botão retornou o próprio botão
(antes interceptado pelo `::before`). Confirmado por `getComputedStyle`:
`.dojo-visual::before` com `pointer-events:none`. Os três botões foram
clicados em sequência na mesma sessão (1440 px, tema claro).

| Estado | investigar | desconto | valor | Feedback (início) | Dimensões |
|---|---|---|---|---|---|
| Antes | `false` | `false` | `false` | "Escolha uma resposta acima. O feedback aparece aqui…" | — |
| Após clique em **investigar** | **`true`** | `false` | `false` | "Boa escolha demonstrativa: investiga antes de conceder; mantém a margem e descobre o critério real por trás do preço." | Clareza 82/100, Escuta 91/100, Argumentação 78/100, Timing 85/100 |
| Após clique em **desconto** | `false` | **`true`** | `false` | "Resposta demonstrativa fraca: concede margem sem entender a objeção e cria urgência artificial — o cliente aprende que basta pressionar." | Clareza 64/100, Escuta 42/100, Argumentação 55/100, Timing 38/100 |
| Após clique em **valor** | `false` | `false` | **`true`** | "Boa escolha demonstrativa: ancora no valor e convida o cliente a quantificar o retorno neste trimestre, em vez de discutir preço no vazio." | Clareza 88/100, Escuta 76/100, Argumentação 90/100, Timing 81/100 |

Cada clique novo desmarca o anterior (`aria-pressed` volta a `false`),
o feedback e as 4 pontuações atualizam com os valores do `DOJO` original
do JS (inalterado), e o aviso "VALORES FICTÍCIOS DE DEMONSTRAÇÃO · NÃO É
AVALIAÇÃO REAL DE DESEMPENHO" continua presente.

Nota de método: na primeira rodada do script, o primeiro clique
(`investigar`) não registrou — a rolagem até o widget usava o
`scroll-behavior:smooth` da página e as coordenadas ficaram obsoletas
durante a animação. O script passou a rolar com `behavior:'instant'` +
1 s de espera, e na re-rodada final os três cliques registraram de
primeira. O defeito era do teste, não da página.

## 4. Arquivos desta pasta (`evidencias/v9.1/execucao/`)

- `RELATORIO-EXECUCAO.md` — este relatório.
- `teste-v91-cdp.mjs` — script de verificação (CDP, sem dependências).
- `resultados-v91.json` — dados brutos de todas as medições (16 cenários
  de cabeçalho + 4 estados do Dojo + erros de console/exceções).
- `header-1440-light.png`, `header-1440-dark.png` — cabeçalho a 1440 px.
- `header-700-light.png`, `header-700-dark.png` — cabeçalho a 700 px.
- `header-640-light.png`, `header-640-dark.png` — cabeçalho a 640 px.
- `header-390-light.png`, `header-390-dark.png` — cabeçalho a 390 px.
- `dojo-after-valor.png` — Dojo após o clique real em "valor".

## 5. Problemas encontrados

1. **Rolagem horizontal a 601–622 px (pré-existente, §2.4):** 8–31 px nos
   dois temas, já presente na v9. Não corrigido — fora do escopo.
2. **Folga 0 px a 640 px no claro (e no escuro da v9):** marca encosta na
   navegação, sem sobreposição e sem rolagem. Sem impacto funcional;
   registrado para conhecimento.
3. Nenhum outro problema. README.md atualizado para v9.1 (versão, os dois
   ajustes e a verificação; o restante do documento, histórico da v7/v8,
   foi preservado).
