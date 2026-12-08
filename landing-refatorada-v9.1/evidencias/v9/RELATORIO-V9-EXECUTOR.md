# Landing v9 — Relatório do executor

Data: 2026-12-06 (execução ~22:45–23:05 -03). Base: cópia da v8 em
`~/workspace/Birth-Hub-360-Landing-v9/` (v6/v7/v8 e `~/workspace/Birthub-360-study/` intocados).
Só `index.html` mudou em relação à v8 — `diff -rq` v8 × v9 confirma: nenhum outro
arquivo alterado. Nada mais foi mexido (headline, matriz de tons, CTA, formulário,
simulador, sandbox, Dojo, vídeo de 10 s, storyboard — tudo como na v8).

## O que mudou (só `index.html`)

### Ajuste 1 — títulos de grupo centralizados (R1 da v8)
- Linha 586 (camada das regras do Marcelo): `.group h3` incluído na regra de
  centralização — `..., .summary-main strong,.group h3{text-align:center}`.
- Cores preservadas: Pilares continua ciano (`--acc-cyan`), Complementares continua
  dourado (`--acc-gold`); só mudou o alinhamento.

### Ajuste 2 — assinatura horizontal maior no desktop
- Linhas 600–602 (header): segundo `<img class="brand-logo">` com
  `assets/brand/birthhub360-logo-horizontal.svg` (163×44 px) + classes
  `brand-symbol` / `brand-name` no símbolo e no texto existentes.
- Linhas 72–74 (CSS desktop): `.brand-symbol{display:none}`,
  `.brand-logo{display:block;height:44px;width:auto}`,
  `.brand-name{display:none}`.
- Linha 382 (media query `@media(max-width:599px)`): mobile volta a exibir símbolo
  30 px + nome e esconde a assinatura —
  `.brand-symbol{display:block}.brand-logo{display:none}.brand-name{display:inline}`.
- Rodapé (linha ~986) usa `.brand` sem essas classes: não foi afetado.

## Medições — Ajuste 1 (centro do TEXTO, medido por Range, não pela caixa)

Desvio = centro horizontal do texto − centro da coluna `.group` que o contém.
(Os dois títulos vivem nas duas colunas do grid 1,15fr/0,85fr; centralizar "na seção"
significa centralizar em cada coluna — é o que a regra `text-align:center` em
`.group h3` faz, conforme o roteiro. O desvio contra o centro total de `#modules`
é −285,3 px / +380,0 px no desktop, por construção do grid de duas colunas, e 0 px
no mobile, onde há uma só coluna.)

| Cenário | Pilares — desvio | Complementares — desvio | Contraste Pilares | Contraste Complementares |
|---|---|---|---|---|
| Desktop 1440 claro | **0 px** (antes: −269,4 px) | **0 px** (antes: −202,8 px) | 6,07:1 | 7,32:1 |
| Desktop 1440 escuro | **0 px** | **0 px** | 10,98:1 | 11,92:1 |
| Mobile 390 claro | **0 px** (antes: −83,4 px) | **0 px** (antes: −111,5 px) | 6,07:1 | 7,32:1 |
| Mobile 390 escuro | **0 px** | **0 px** | 10,98:1 | 11,92:1 |

Contraste medido a partir das cores computadas (`--acc-cyan` #02648F claro /
#00D4FF escuro; `--acc-gold` #6E4B00 claro / #FFC107 escuro) sobre o fundo do
`body` (#F4F7FB claro / #0D0D0D escuro). Todos ≥ 4,5:1. ✓

Auditoria de todos os 25 `h1/h2/h3` da página (antes e depois): após o ajuste, os
únicos títulos com `text-align:start` são os mesmos da v8, fora do escopo do R1 —
o headline do herói (`h1` Dados/Inteligência/Execução, alinhado à esquerda por
desenho) e dois títulos dentro do painel escuro "Centro de comando" (`h2`
"Oportunidade #1042" e `h3` "Copiloto IA"). Nenhum título de seção ficou
descentralizado.

## Medições — Ajuste 2 (cabeçalho)

| Cenário | Exibido | Medido |
|---|---|---|
| Desktop 1440 claro/escuro | assinatura horizontal 162,6×44 px; símbolo e nome ocultos | header 76 px, sem overflow (`scrollWidth == clientWidth`); nav-links Demonstração/Módulos/Agentes/Entrar visíveis (borda direita até 1303 px), botão de tema visível (1361 px), botão Menu oculto (desktop) |
| Mobile 390 claro/escuro | símbolo 30×30 px + nome "Birth Hub 360°" (118,1 px); assinatura oculta | header 62 px, sem overflow; botão Menu e botão de tema visíveis; nav-links ocultos (como na v8) — idêntico à v8 |

## ⚠️ ACHADO — assinatura horizontal ilegível no tema claro (desktop)

O Ajuste 2 foi implementado como pedido, mas a verificação encontrou um problema
no próprio arquivo da assinatura (`assets/brand/birthhub360-logo-horizontal.svg`):
o wordmark usa o gradiente vertical `bh-gold-metal` com topo **#F8F9FF (quase
branco)**. Sobre o fundo claro #F4F7FB, os contrastes das paradas do gradiente são:

| Parada do gradiente | vs fundo claro #F4F7FB | vs fundo escuro #0D0D0D |
|---|---|---|
| #F8F9FF (topo, 0%) | **1,02:1** | 18,50:1 |
| #00D4FF (45%) | 1,65:1 | 10,98:1 |
| #FF2D9B (78%) | 3,20:1 | 5,65:1 |
| #FFC107 (base, 100%) | 1,52:1 | 11,92:1 |

Ou seja: **no tema claro nenhuma parte do wordmark chega a 4,5:1 e a metade
superior das letras é praticamente invisível** — confirmado visualmente nos
screenshots (recorte ampliado do cabeçalho claro mostra só um traço esmaecido de
"BIRTH HUB 360°"). No tema escuro a assinatura renderiza nítida e colorida.
O emblema circular (disco #0D0D0D) está legível nos dois temas; o problema é só o
wordmark.

Não apliquei nenhuma correção improvisada (filtro CSS, fundo escuro atrás do logo,
etc.): isso alteraria a marca sem autorização e foge do escopo dos dois ajustes.
**Decisão pendente do coordenador/Marcelo:** fornecer uma variante clara da
assinatura (wordmark escuro), aceitar a assinatura só no tema escuro, ou outra
solução de marca. Até lá, o Ajuste 2 está implementado e verificado no escuro, e
com ressalva no claro.

## Evidências (`evidencias/v9/`)

- Antes/depois dos títulos (1440 e 390, claro e escuro):
  `before-modules-{desktop-1440,mobile-390}-{light,dark}.png`,
  `after-modules-{desktop-1440,mobile-390}-{light,dark}.png`
  (os "before" foram capturados servindo a v8 intacta na porta 8136, sem tocar
  na v8; a primeira leva de `before-modules-*` saiu com o herói por falha de
  rolagem suave e foi refeita com rolagem instantânea).
- Cabeçalho antes/depois: `before-header-*` (v9 pré-ajuste) e
  `after-header-{desktop-1440,mobile-390}-{light,dark}.png`.
- Dados brutos: `before-measurements.json`, `after-measurements.json`,
  `before-titles-audit.json`, `after-titles-audit.json`
  (25 títulos auditados em cada cenário).
- Método: Chromium headless 156 (`~/.cache/ms-playwright/chromium-1248/`), porta
  de debug 9335, profile próprio em `/tmp/v9-chrome-profile`, servidores
  `http.server` próprios nas portas 8135 (v9) e 8136 (v8, só leitura), encerrados
  ao fim. O Chrome da porta 9224 e os servidores 8126/8127 não foram tocados.
