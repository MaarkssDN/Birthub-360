# Parecer de auditoria independente — Landing Birth Hub 360° v9.1

**Auditor:** Agente 09, Silas (independente — não executou nada desta versão)
**Data:** 2026-12-07
**Alvo:** `~/workspace/Birth-Hub-360-Landing-v9.1/` (cópia de trabalho)
**Base de comparação:** `~/workspace/Birth-Hub-360-Landing-v9/`
**Veredito: APROVADO COM RESSALVAS**

Os dois ajustes da v9.1 funcionam como especificado, medidos com scripts próprios
e sem reutilizar nenhum número do executor. As duas ressalvas (R1 e R2) são
**pré-existentes na v9**, idênticas ou ligeiramente piores lá — a v9.1 não
introduziu nem piorou nenhuma delas. Nada no escopo da v9.1 falhou.
Este parecer **não autoriza divulgação, merge, push ou deploy**; a divulgação
segue bloqueada até a decisão do Marcelo (G7), como nas versões anteriores.

## 1. Método (medições próprias)

- Chromium headless `~/.cache/ms-playwright/chromium-1248/chrome-linux/chrome`
  (Google Chrome for Testing 156.0.8078.4), CDP puro, sem dependências, com
  scripts próprios: `silas-auditoria.mjs`, `silas-auditoria2.mjs`,
  `silas-auditoria3.mjs`, `silas-auditoria4.mjs`, `silas-auditoria5.mjs`
  (nesta pasta, com logs `silas-auditoria*.log` e dados brutos
  `silas-resultados*.json`).
- Páginas servidas por HTTP local somente-leitura (v9.1 na porta 8131/8141/
  8151/8161/8171; v9 na 8132/8142/8152, por rodada). Nada foi escrito na v9,
  v8, v7, v6 nem em `~/workspace/Birthub-360-study/`; o repo oficial não foi tocado.
- Cliques de mouse por `Input.dispatchMouseEvent` e toque por
  `Input.dispatchTouchEvent` (toque emulado, viewport móvel 390×844, conforme
  aceito no escopo — **toque em dispositivo físico real não foi testado**).
  Nenhum teste usou `.click()` dentro da página.
- **Zero erros de console, zero exceções** em todas as rodadas (~40 navegações,
  3 perfis de Chrome, incluindo um perfil limpo).

## 2. Escopo verificado — o que de fato mudou (diff próprio)

`diff -rq` v9 × v9.1: só `index.html` e `README.md` diferem, mais a pasta nova
`evidencias/v9.1/`. Nenhum asset alterado. O diff de `index.html` é exatamente:
**12 linhas adicionadas** (dois blocos `@media(min-width:600px)` e
`@media(min-width:768px)` com regras `html[data-theme="light"] .brand …`) e
**1 linha alterada** (acréscimo de `pointer-events:none` em
`.dojo-visual::before`, linha 248). **Nenhum elemento HTML foi alterado.**

SHA-256 de `index.html` (medidos por mim, conferem com os afirmados pelo executor):
- v9: `130fcb46d446bd9dd3be943fe3e129a4d13720cbe50c3ee3604ec45441ed312e`
- v9.1: `9958772d3e6b46bee612d91518ad29d3b60a85e084d6631192b88c3cbbd9c824`

`pointer-events` no CSS: só `.dojo-visual::before` (248) entre as regras do
Dojo — confirmado também por `getComputedStyle(el, '::before').pointerEvents
=== 'none'`. As outras ocorrências (` .orbit`, linha 132; `.continue-btn`,
linhas 467–468) são pré-existentes e alheias ao Dojo. README.md atualizado
para v9.1 (verificado por grep).

## 3. A. Marca — medidas próprias

Larguras medidas: 320, 340, 360, 375, 390, 599, 600, 601, 622, 640, 700, 767,
768, 1024, 1440 px, temas claro e escuro. "Folga" = distância entre a borda
direita da marca e a borda esquerda da navegação. "Rolagem real" =
`scrollWidth − clientWidth` (excesso rolável de fato) e `scrollX` após
`scrollTo({left:100, behavior:'instant'})` — ver §6 sobre a métrica do executor.

### 3.1 Tema claro (v9.1)

| Largura | Símbolo | Nome (larg. × fonte) | Logo | Marca total | Folga p/ navegação | Rolagem real |
|---|---|---|---|---|---|---|
| 1440 | 46×46 | 154,97 px × 21 px, 1 linha | oculta | 214,97 × 46 px | 639,79 px | 0 |
| 1024 | 46×46 | 154,97 px × 21 px, 1 linha | oculta | 214,97 × 46 px | 261,27 px | 0 |
| 768 | 46×46 | 154,97 px × 21 px, 1 linha | oculta | 214,97 × 46 px | 28,29 px | 0 |
| 767 | 32×32 | 118,08 px × 16 px, 1 linha | oculta | 160,08 × 44 px | 82,28 px | 0 |
| 700 | 32×32 | 118,08 px × 16 px, 1 linha | oculta | 160,08 × 44 px | 21,31 px | 0 |
| 640 | 32×32 | 118,08 px × 16 px, 1 linha | oculta | 160,08 × 44 px | −0,01 px (encosta) | **5 px** |
| 622 | 32×32 | 118,08 px × 16 px, 1 linha | oculta | 160,08 × 44 px | 0 px | **22 px (R1)** |
| 601 | 32×32 | 118,08 px × 16 px, 1 linha | oculta | 160,08 × 44 px | 0 px | **42 px (R1)** |
| 600 | 32×32 | 118,08 px × 16 px, 1 linha | oculta | 160,08 × 44 px | 0 px | **43 px (R1)** |
| 599 | 30×30 | 118,08 px × 16 px, 1 linha | oculta | 156,08 × 44 px | 249,58 px | 0 |
| 390 | 30×30 | 118,08 px × 16 px, 1 linha | oculta | 156,08 × 44 px | 40,58 px | 0 |
| 360 | 30×30 | 118,08 px × 16 px, 1 linha | oculta | 156,08 × 44 px | — | 0 |
| 340 | 30×30 | 108,66 px × 16 px, **2 linhas (R2)** | oculta | 146,66 × 44 px | — | 0 |
| 320 | 30×30 | 88,66 px × 16 px, **2 linhas (R2)** | oculta | 126,66 × 44 px | 0 px | 0 |

Em todos os cenários: marca dentro do cabeçalho na vertical (76 px desktop /
62 px mobile), sem corte da marca e sem sobreposição com a navegação. A troca
de composição ocorre exatamente em 600 px (compacta 32/16/10) e 768 px
(ampliada 46/21/14), conforme especificado — conferido nas larguras
imediatamente abaixo e acima (599/600 e 767/768).

### 3.2 Tema escuro (v9.1 — inalterado em relação à v9)

| Largura | Símbolo | Nome | Logo | Marca total | Folga | Rolagem real |
|---|---|---|---|---|---|---|
| 1440 | oculto | oculto | 162,59 × 44 px | 162,59 × 44 px | 692,17 px | 0 |
| 768 | oculto | oculto | 162,59 × 44 px | 162,59 × 44 px | 80,67 px | 0 |
| 700 | oculto | oculto | 162,59 × 44 px | 162,59 × 44 px | 18,80 px | 0 |
| 640 | oculto | oculto | 162,59 × 44 px | 162,59 × 44 px | 0 px | **8 px (R1)** |
| 622 | oculto | oculto | 162,59 × 44 px | 162,59 × 44 px | 0,01 px | **25 px (R1)** |
| 601 | oculto | oculto | 162,59 × 44 px | 162,59 × 44 px | 0 px | **45 px (R1)** |
| 390 / 320 | 30×30 | 118,08 px / 88,66 px (320: 2 linhas, R2) | oculta | 156,08 / 126,66 × 44 px | 40,58 / 0 px | 0 |

Assinatura horizontal da v9 preservada no escuro (~163×44 px); celular
compacto idêntico nos dois temas.

### 3.3 Contraste do nome no claro — dois métodos independentes

- **Por `getComputedStyle`** (cores computadas, WCAG 2.2): `Birth Hub`
  `#33406A` sobre `#F4F7FB` = **9,39:1**; `360°` em negrito `#B81160` sobre
  `#F4F7FB` = **5,95:1**. Ambos ≥ 4,5:1 (AA). Idênticos a 768, 1024 e 1440 px.
- **Por amostragem de pixels** (`silas-pixels.py`, PIL, sobre as capturas
  `silas-header-1440/768/390-light.png`; fundo amostrado `#F4F7FB`):
  cor dominante do texto ~`#384868` = **8,52:1**; `360°` ~`#B81868` =
  **5,80:1**. Valores ligeiramente menores que o cálculo exato por causa do
  antialiasing/agrupamento em baldes de 16 tons — ainda assim com folga acima
  de 4,5:1. A marca é legível no claro: o defeito da v9 (1,02–3,20:1) está resolvido.

### 3.4 Tema inicial e nome acessível

- **Perfil limpo** (novo `user-data-dir`, sem `localStorage`): tema inicial
  `light`, `birthhub_theme` = `null`, `prefers-color-scheme: dark` = `false`.
  O claro continua sendo o tema inicial. **PASS.**
- **Nome acessível único após alternar o tema** (clique real no botão de tema
  claro→escuro→claro): `.brand[aria-label]` = **1 ocorrência**,
  `aria-label="Birth Hub 360° — início"`, sem `title` no link e sem `title` /
  `aria-label` em nenhum filho; texto da marca `Birth Hub 360°`. **PASS.**

## 4. B. Dojo — clique real de mouse E toque

`getComputedStyle('.dojo-visual', '::before').pointerEvents === 'none'`.
`elementFromPoint` no centro de cada botão retornou o próprio botão nas 4
interações (antes, a camada `::before` interceptava). Nenhum `.click()` usado.

### 4.1 Mouse real — `Input.dispatchMouseEvent` (1440 px, tema claro)

| Clique | `elementFromPoint` | aria-pressed antes | aria-pressed depois | Feedback (início) | Dimensões |
|---|---|---|---|---|---|
| investigar | botão | inv F · des F · val F | **inv T** · des F · val F | "Boa escolha demonstrativa: investiga antes de conceder…" | Clareza 82/100, Escuta 91/100, Argumentação 78/100, Timing 85/100 |
| desconto | botão | inv T · des F · val F | inv **F** · **des T** · val F | "Resposta demonstrativa fraca: concede margem sem entender a objeção…" | Clareza 64/100, Escuta 42/100, Argumentação 55/100, Timing 38/100 |
| valor | botão | inv F · des T · val F | inv F · des **F** · **val T** | "Boa escolha demonstrativa: ancora no valor e convida o cliente a quantificar o retorno…" | Clareza 88/100, Escuta 76/100, Argumentação 90/100, Timing 81/100 |

Cada clique novo desmarca o anterior (`aria-pressed` volta a `false`), o
feedback e as 4 pontuações atualizam com os valores do `DOJO` original, e o
aviso "VALORES FICTÍCIOS DE DEMONSTRAÇÃO · NÃO É AVALIAÇÃO REAL DE
DESEMPENHO" continua presente. Captura: `silas-dojo-valor-mouse.png`
(re-confirmação em sessão limpa, mesmo resultado).

### 4.2 Toque — `Input.dispatchTouchEvent` (viewport móvel 390×844, emulado)

| Toque | `elementFromPoint` | aria-pressed antes | aria-pressed depois | Feedback | Dimensões |
|---|---|---|---|---|---|
| valor | botão | inv F · des F · val F | inv F · des F · **val T** | "Boa escolha demonstrativa: ancora no valor…" | Clareza 88/100, Escuta 76/100, Argumentação 90/100, Timing 81/100 |

O defeito R2 da v9 (Dojo não respondia a clique real) está **corrigido** para
mouse e toque. **PASS.**

## 5. C. Regressão

| Item | Resultado medido |
|---|---|
| Centralização "Pilares operacionais" | `text-align: center`, desvio do centro 0,00 px. **PASS** |
| Centralização "Complementares" | `text-align: center`, desvio do centro 0,00 px. **PASS** |
| Menu móvel (390 px) | Clique real em `#menu-btn` abre o menu (`hidden=false`, `aria-expanded=true`, 7 links visíveis); clique real em "Simulador" navega para `#simulator` (seção em vista, menu fecha). **PASS** |
| CTA "Experimentar a demonstração" | Clique real no hero leva a `#sandbox`, sandbox em vista. **PASS** |
| Sandbox | Clique real em `#1038` troca a oportunidade (`#1042 false`, `#1038 true`, título "Oportunidade #1038"); clique real em "Aprovar ação" muda o status ("Ação aprovada por você — execução simulada registrada. Nenhum envio real foi feito.") e a linha do tempo passa a 4 itens. **PASS** |
| Simulador | Padrão 15 · 8 h · 30% · R$ 70 → **156 h/mês · R$ 10.920**. Perturbação 30 pessoas → 312 h/mês · R$ 21.840; restaurado 15 → 156 h/mês · R$ 10.920. **PASS** |
| Vídeo de 10 s | `enxame-agentes.mp4`, duração **10 s**, `play()` OK (mudo), `currentTime` 0,11 → 1,43 s em 2 s de parede. **PASS** |
| Formulário demonstrativo | Campos `demo-nome`, `demo-email`, `demo-empresa`, `demo-whatsapp`; nota "Demonstração interativa local · nenhum envio externo."; clique real no submit gera `mailto:?subject=Solicitação de demonstração — Birth Hub 360°` com corpo contendo nome, e-mail, empresa, WhatsApp e "Formulário demonstrativo — canal oficial de contato pendente. Nenhum envio externo." **PASS** |
| Ausência da promessa de 1 dia útil | `innerText` da página: sem "dia útil" e sem "resposta em". **PASS** |
| Erros de console | **0** em todas as rodadas. **PASS** |

## 6. Ressalvas (pré-existentes na v9 — não causadas pela v9.1)

### R1 — Rolagem horizontal real e botão de tema cortado na faixa ~600–660 px

Confirmado na v9 e na v9.1, nos dois temas. Medição correta da rolagem:
`scrollWidth − clientWidth` **e** `scrollX` após `scrollTo` instantâneo
(a página tem `scroll-behavior:smooth`, então leitura síncrona após
`scrollTo` dá 0 — armadilha de método que também afetou a primeira rodada
desta auditoria e a do executor no Dojo).

| Largura | v9.1 claro | v9.1 escuro | v9 (ambos os temas) |
|---|---|---|---|
| 601 px | 42 px | 45 px | 45 px |
| 622 px | 22 px | 25 px | 25 px |
| 640 px | 5 px | 8 px | 8 px |
| 700 px / ≤599 px | 0 | 0 | 0 |

Causa: navegação de 442 px + marca + padding de 4,5% excede a largura; o
culpado medido é o `header nav` (borda direita em 628–632 px contra
`clientWidth` de 586–625 px). Efeito visível no estado inicial (sem rolagem):
a 601 px o botão de tema está **praticamente invisível** (~1,6 px visíveis à
esquerda da barra de rolagem; capturas `silas-header-601-light-sem-rolagem.png`);
a 622 px está **meio cortado** (~21,6 px de 44 px visíveis;
`silas-header-622-light-sem-rolagem.png`); a 640 px perde 5–8 px da borda.
**A v9.1 não piorou nenhuma largura que cabia na v9; no claro, melhorou
ligeiramente (42 vs 45 px a 601 px; 22 vs 25 px a 622 px; 5 vs 8 px a 640 px)
porque a marca compacta (160,08 px) é 2,51 px mais estreita que a assinatura
da v9 (162,59 px).** No escuro, idêntico à v9. Corrigir exige mexer na
navegação — fora do escopo dos dois ajustes, como já registrado pelo executor.

**Correção ao relatório do executor:** os valores dele (28 px a 601 px, 8 px a
622 px, "não" a 640 px) usam `scrollWidth − innerWidth` e subestimam a rolagem
em exatos 15 px (a largura da barra de rolagem); a rolagem real é 42/22/5 px
e existe também a 640 px. Os demais números dele conferem com os meus dentro
de ~1 px.

### R2 — Nome da marca quebra em duas linhas em telas muito estreitas (≤ ~350 px)

A 320 px e 340 px, no claro e no escuro, o nome aparece em duas linhas
("Birth Hub" / "360°") — comprovado pela posição vertical do `<b>360°</b>`
(y 29,5 contra y 11,3 da primeira linha) e pela captura
`silas-header-320-light.png`. A 360 px já é uma só linha (118,08 px). O
cabeçalho não corta nada (marca 126,66×44 px dentro dos 62 px do cabeçalho),
não há sobreposição nem rolagem horizontal. **Idêntico na v9** (mesmos números
a 320/340/360/375/390 px): pré-existente, fora do escopo da v9.1, e restrito
a larguras abaixo do celular comum (360 px). Observação: `getClientRects()`
do `.brand-name` retorna 1 rect mesmo quebrado (o span é item flex, portanto
blockificado); a quebra só se detecta pela posição do `<b>` — a checagem
`singleLine` do executor não a detectaria.

## 7. Não verificado

- **Toque em dispositivo físico real** — o toque foi validado por
  `Input.dispatchTouchEvent` com emulação (viewport móvel 390×844), método
  aceito no escopo; não houve aparelho físico nesta auditoria.
- **Homologação em Windows real** — medições feitas em Chromium headless no
  Linux; Windows real não foi homologado (fora do escopo desta auditoria).
- Nada mais ficou sem verificar: todos os itens A, B e C do escopo foram
  medidos com evidência própria.

## 8. Arquivos de evidência (nesta pasta, `evidencias/v9.1/`)

- `PARECER-SILAS-V9.1.md` — este parecer.
- `silas-auditoria.mjs` + `silas-auditoria.log` + `silas-resultados.json` —
  cabeçalho (24 cenários v9.1 + 12 v9), tema padrão, nome acessível, Dojo
  (mouse), regressão.
- `silas-auditoria2.mjs` + `silas-auditoria2.log` + `silas-resultados2.json` —
  quebra de linha a 320–390 px (v9.1 × v9), excesso de rolagem a 622/640/700 px,
  formulário (re-teste com ids corretos), menu móvel (re-teste).
- `silas-auditoria3.mjs` + `silas-auditoria3.log` + `silas-resultados3.json` —
  rolagem horizontal real (scrollX instantâneo) a 601/622/640 px, v9.1 × v9.
- `silas-auditoria4.mjs` — recapturas limpas do cabeçalho a 601/622 px sem rolagem.
- `silas-auditoria5.mjs` — recaptura correta do Dojo após clique real em "valor".
- `silas-pixels.py` + `silas-pixels.txt` — amostragem de pixels e contraste.
- `silas-header-*.png` (1440/1024/768/767/700/640/622/601/600/599/390/360/320,
  claro e escuro; `*-sem-rolagem.png` documentam o corte do botão de tema) e
  `silas-header-*.json` (rects do nome para a amostragem de pixels).
- `silas-dojo-valor-mouse.png` — Dojo após clique real de mouse em "valor"
  (feedback + 4 dimensões). Nota de método: `silas-dojo-after-valor-mouse.png`
  capturou o hero por causa da semântica de `captureBeyondViewport`; os dados
  de estado daquela rodada são válidos, mas a captura válida é
  `silas-dojo-valor-mouse.png`.
- `silas-header-601/622-light-clip.png` (da rodada 3) foram capturadas com a
  página ainda rolada e **não** representam o estado inicial; as válidas são
  as `*-sem-rolagem.png`.
