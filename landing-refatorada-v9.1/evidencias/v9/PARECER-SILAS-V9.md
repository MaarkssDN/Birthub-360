# Parecer de auditoria independente — Landing v9 (Birth Hub 360)

**Auditor:** Silas (Agente 09) — auditoria somente leitura, sem nenhuma edição.
**Data:** 2026-12-06 (execução ~23:00–23:30 -03).
**Base auditada:** `~/workspace/Birth-Hub-360-Landing-v9/` (v6/v7/v8 e `~/workspace/Birthub-360-study/` intocados; repo oficial intocado).
**Relatório do executor usado como referência, não como prova:** `evidencias/v9/RELATORIO-V9-EXECUTOR.md`.

## Veredito: APROVADO COM RESSALVAS

Os dois ajustes autorizados para a v9 foram implementados corretamente e verificados
com medições próprias. Nenhum dos dois ajustes tem defeito de implementação.
A ressalva R1 é grave e **bloqueia a divulgação da v9 no tema claro** (o tema
padrão), mas não é um defeito do trabalho do executor: é um problema do asset de
marca, pré-existente, que a v9 expôs — e a correção exige decisão do Marcelo
(variante clara da assinatura, assinatura só no escuro, ou outra solução de marca).
A ressalva R2 é um defeito real de interação, pré-existente desde a v8, fora do
escopo da v9, que esta auditoria encontrou e documenta.

---

## 1. Método (independente do executor)

- Servidor próprio `python3 -m http.server` na porta **8137** (só v9), encerrado ao fim.
  Servidores 8126/8127 e o Chrome da porta 9224 não foram tocados.
- Chromium headless próprio (`~/.cache/ms-playwright/chromium-1248/chrome-linux/chrome`),
  porta de debug **9336**, profile próprio, via `playwright-core` instalado em
  `/tmp/audit-v9` (o `/tmp` foi limpo ao fim da sessão; os scripts de auditoria
  se perderam com ele — o método está descrito aqui e os resultados brutos estão
  nos JSONs abaixo; nada mais dependia deles).
- Medições próprias: centro do **texto** (via `Range`, não pela caixa) vs centro da
  coluna `.group`; contraste WCAG calculado das cores computadas; `elementFromPoint`
  e clique real de mouse (CDP) para o Dojo; comparação de SHA do vídeo; `diff -rq`.
- Evidências desta auditoria (não sobrescrevi as do executor):
  `evidencias/v9/auditoria/` — `auditoria-v9.json` (resultados brutos completos),
  `auditoria-v9-complemento.json` (sondas v8-Dojo e formulário inválido),
  screenshots `aud-header-*`, `aud-modules-*`, `aud-wordmark-{light,dark}-zoom4x.png`,
  `aud-mobile-menu-390.png`, `aud-modules-p05-open.png`, `aud-form-invalid.png`.

## 2. Escopo — CONFIRMADO

`diff -rq` v8 × v9: **só `index.html` difere** (nenhum outro arquivo alterado).
O diff mostra exatamente os 4 trechos afirmados pelo executor:

| Trecho | Conteúdo |
|---|---|
| linhas 72–74 | `.brand .brand-symbol{display:none}`, `.brand-logo{display:block;height:44px;width:auto}`, `.brand-name{display:none}` (desktop) |
| linha 382 | media query `max-width:599px`: mobile volta a símbolo 30 px + nome e esconde a assinatura |
| linha 586 | `.group h3` incluído na regra de centralização da camada do Marcelo |
| linhas 600–602 | segundo `<img class="brand-logo">` com `assets/brand/birthhub360-logo-horizontal.svg` (163×44) + classes `brand-symbol`/`brand-name` |

Nada mais mudou: headline, matriz de tons, CTA, formulário, simulador, sandbox,
Dojo, vídeo de 10 s e storyboard estão como na v8.

## 3. Ajuste 1 — Centralização dos títulos de grupo: CONFIRMADO

Desvio = centro horizontal do texto − centro da coluna `.group` que o contém
(medido por `Range`; os títulos vivem nas duas colunas do grid 1,15fr/0,85fr —
centralizar "na seção" é centralizar em cada coluna, como faz `text-align:center`).

| Cenário | Pilares — desvio | Complementares — desvio | Contraste Pilares | Contraste Complementares |
|---|---|---|---|---|
| Desktop 1440 claro | **0 px** | **0 px** | **6,07:1** | **7,32:1** |
| Desktop 1440 escuro | **0 px** | **0 px** | **10,98:1** | **11,92:1** |
| Mobile 390 claro | **−0,01 px** (arredondamento) | **−0,01 px** | **6,07:1** | **7,32:1** |
| Mobile 390 escuro | **−0,01 px** | **−0,01 px** | **10,98:1** | **11,92:1** |

Valores idênticos aos do executor, reproduzidos de forma independente.
Cores computadas conferidas: `--acc-cyan` #02648F claro / #00D4FF escuro;
`--acc-gold` #6E4B00 claro / #FFC107 escuro; fundo do body #F4F7FB claro /
#0D0D0D escuro. Todos ≥ 4,5:1. Screenshots `aud-modules-*` confirmam
visualmente os dois títulos centralizados em cada coluna. ✓

## 4. Ajuste 2 — Assinatura horizontal maior no desktop: IMPLEMENTAÇÃO CONFIRMADA, ASSET COM DEFEITO

### 4.1 Implementação — correta

| Cenário | Medido (próprio) |
|---|---|
| Desktop 1440 claro/escuro | assinatura 162,6×44 px (`assets/brand/birthhub360-logo-horizontal.svg`); símbolo e nome ocultos (`display:none`); header 76 px; sem overflow (`scrollWidth == clientWidth == 1440`); nav Demonstração/Módulos/Agentes/Entrar visíveis (borda direita até 1317 px); botão de tema visível; botão Menu oculto |
| Mobile 390 claro/escuro | assinatura oculta; símbolo 30×30 px + nome "Birth Hub 360°" (118,1 px); header 62 px; sem overflow; botão Menu e botão de tema visíveis; nav-links ocultos — idêntico à v8 |

### 4.2 R1 (GRAVE) — Assinatura praticamente ilegível no tema claro — CONFIRMADO

O wordmark do SVG usa o gradiente vertical `bh-gold-metal` com topo **#F8F9FF
(quase branco)**. Contrastes medidos por mim, parada a parada, contra o fundo
efetivo (o `background` computado do header é **transparente** nos dois temas;
o fundo efetivo atrás do wordmark é o do body):

| Parada do gradiente | vs claro #F4F7FB | vs escuro #0D0D0D |
|---|---|---|
| #F8F9FF (topo, 0%) | **1,02:1** | 18,50:1 |
| #00D4FF (45%) | **1,65:1** | 10,98:1 |
| #FF2D9B (78%) | **3,20:1** | 5,65:1 |
| #FFC107 (base, 100%) | **1,52:1** | 11,92:1 |

Números idênticos aos do executor, reproduzidos de forma independente.
**No tema claro nenhuma parte do wordmark chega a 4,5:1.** Confirmação visual:
`aud-wordmark-light-zoom4x.png` (recorte ampliado 4×) mostra só fragmentos
esmaecidos da metade inferior das letras — a metade superior some no fundo;
`aud-header-1440-light.png` mostra o cabeçalho com a marca fantasma.
No escuro (`aud-wordmark-dark-zoom4x.png`) a assinatura é nítida e colorida.
O emblema circular (disco #0D0D0D) está legível nos dois temas; o problema é
só o wordmark.

**Avaliação do auditor — isto bloqueia a entrega ou é ressalva?**
É ressalva com efeito de bloqueio **para divulgação**, não para o código:

- O defeito está no **asset** (`assets/brand/birthhub360-logo-horizontal.svg`,
  arquivo pré-existente, inalterado pela v9), não na implementação. O executor
  fez certo em não aplicar correção improvisada (filtro CSS, fundo escuro atrás
  do logo etc.): isso alteraria a marca sem autorização.
- Mas o tema claro é o **tema padrão** da landing (verificado: sem
  `localStorage`, a página abre em claro). Ou seja, na primeira impressão
  padrão da v9, o nome da marca no cabeçalho é invisível — o que anula o
  próprio objetivo do Ajuste 2 ("logo maior no desktop", marca mais presente).
- Por isso: **a v9 está aprovada como implementação, mas não deve ser divulgada
  no tema claro até que o Marcelo decida a solução de marca.** A decisão é
  dele, não do executor nem do auditor. Opções (a ele):
  1. fornecer uma **variante clara da assinatura** (wordmark escuro) e usá-la no tema claro;
  2. **assinatura só no tema escuro** (claro volta a símbolo 36 px + nome em texto, como na v8);
  3. outra solução de marca (ex.: assinatura redesenhada com contorno/versão monocromática escura).
- Qualquer uma das três é mudança pequena e localizada (asset e/ou regra de
  exibição por tema), mas **precisa de nova verificação** antes de divulgar.

## 5. Promessa continua removida — CONFIRMADO

Texto renderizado (`document.body.innerText`): **0 ocorrências** de
"1 dia útil", "Solicitar demonstração", "Sessão guiada" e "resposta em até".
O `mailto` gerado pelo formulário (após preenchimento válido) usa
"**Solicitação** de demonstração — Birth Hub 360°" (assunto e corpo) e o corpo
declara "Formulário demonstrativo — canal oficial de contato pendente. Nenhum
envio externo." — não é a promessa removida. (As ocorrências de "1 dia útil"
em `README.md` são registro histórico da v8, fora da página; a página em si
está limpa.) ✓

## 6. Regressões — TODAS PASSAM, EXCETO O ACHADO R2 (PRÉ-EXISTENTE)

| Checagem | Resultado (próprio) |
|---|---|
| Tema claro padrão | abre em `light` sem `localStorage` ✓ |
| Toggle dark persistido | toggle → `dark`, `localStorage birthhub_theme=dark`, **persiste após reload** ✓ |
| Sandbox | presente (`#sandbox`, "Centro de comando / HUB COMERCIAL / Pipeline comercial") ✓ |
| Módulos — P05 abre | `aria-expanded=true`, painel visível com "P05 · PILAR OPERACIONAL / Previsibilidade Comercial / Entregar previsões financeiras confiáveis…" ✓ |
| Simulador | padrão **156 h/mês · R$ 10.920** ✓; ponto de controle 10·10h·50%·R$100 → 217 h/mês · R$ 21.667 (conta usa horas não arredondadas: 216,67×100 — consistente); retorno ao padrão restaura 156 h/mês · R$ 10.920 ✓ |
| Formulário válido | gera `mailto:` com os dados, status "Abrindo seu aplicativo de e-mail…", **sem sucesso fingido** ✓ |
| Formulário inválido | status "Corrija os campos destacados acima e envie novamente.", 3 campos `aria-invalid` (nome, e-mail, empresa) com mensagens, **nenhum `mailto` gerado** ✓ |
| Menu móvel @390 | abre (`aria-expanded=true`), 7 links (Demonstração, Módulos, Agentes, Dojo, Simulador, Perguntas frequentes, Entrar na plataforma) ✓ |
| Overflow | **zero** em 320 / 360 / 390 / 768 / 1024 / 1440 (`scrollWidth == clientWidth` em todas) ✓ |
| Erros de console | **zero** em toda a sessão ✓ |
| URLs remotas | **zero** requisições externas (tudo `127.0.0.1:8137`) ✓ |
| Vídeo | **único** `<video>`, `assets/video/enxame-agentes.mp4`, duração **10 s**; SHA256 **0ba55ef9d5ee5afeb40b2f2b08251373905183184dbd343f07b97dba85dff8e9 — idêntico ao da v8** ✓ |

Artefatos de medição, não defeitos: 2 `requestfailed` na sessão — o `mailto:`
(abortado por não haver cliente de e-mail no headless, esperado) e o `.mp4`
(abortado pela minha própria sonda de metadados; a duração de 10 s foi lida
com sucesso). Nenhum erro de console associado.

### R2 — Dojo: clique real do mouse é interceptado; feedback só via clique programático (PRÉ-EXISTENTE, v8 também)

Achado novo desta auditoria, **não** do executor, e **não** é regressão da v9
(o CSS/HTML do Dojo não foi tocado pelo diff da v9):

- `elementFromPoint` no centro do primeiro `.dojo-opt` retorna
  `DIV.dojo-visual#dojo-widget` — não o botão. O culpado é
  `.dojo-visual::before` (linha 236): `position:absolute; inset:0` com
  `pointer-events:auto` (padrão) — um overlay decorativo que cobre todo o
  widget e fica acima dos botões na ordem de pintura, interceptando o ponteiro.
- **Clique real de mouse (CDP) no botão: nada acontece** — `aria-pressed`
  continua `false`, o feedback não muda. Só o clique via JS (`.click()`)
  dispara o handler, e aí o feedback aparece corretamente ("Boa escolha
  demonstrativa…", Clareza 82/100, Escuta 91/100, Argumentação 78/100,
  Timing 85/100, com rótulo de valores fictícios).
- **Classificação:** verifiquei a v8 servida somente leitura (porta 8138):
  comportamento **idêntico** — mesmo `elementFromPoint`, mesmo `pointer-events:
  auto`, clique real também não altera o feedback. É defeito pré-existente
  (provavelmente desde a introdução do Dojo), que a auditoria da v8 não
  detectou — possivelmente porque testou via clique programático, como o meu
  fallback fez.
- **Impacto:** o roleplay interativo do Dojo — uma das demonstrações da página —
  **não responde a cliques reais de usuário** (mouse/toque) em nenhuma das
  versões. A lógica de feedback funciona; a interação está quebrada.
- **Correção (para decisão, não aplicada):** uma linha de CSS —
  `pointer-events:none` em `.dojo-visual::before`. É correção segura e
  localizada, mas toca comportamento herdado da v8; cabe ao coordenador/Marcelo
  decidir se entra numa v9.1 ou numa v10 — e exige re-verificação com clique
  real. Não bloqueia a v9 sozinha (o defeito já existia na v8 aprovada), mas
  não deve seguir sem registro: está registrado aqui como R2.

## 7. O que falta (resumo para o coordenador)

1. **R1 — decisão do Marcelo (bloqueia divulgação no claro):** variante clara
   da assinatura, assinatura só no escuro, ou outra solução de marca. Depois
   da decisão, implementar e re-verificar (contraste do wordmark no claro e
   screenshots do cabeçalho) antes de divulgar.
2. **R2 — decisão do coordenador/Marcelo:** aplicar `pointer-events:none` em
   `.dojo-visual::before` (v9.1 ou v10) e re-verificar o Dojo com clique real
   de mouse — hoje a interação está quebrada desde a v8.
3. Nada mais falta para os dois ajustes da v9: centralização (0 px nos
   4 cenários, contrastes ≥ 4,5:1) e logo maior no desktop (162,6×44 px,
   mobile inalterado) estão verificados e corretos.

## 8. Higiene

- Nenhum arquivo editado fora de `evidencias/v9/auditoria/` (só leitura no
  restante da v9; v6/v7/v8 e `Birthub-360-study/` intocados).
- Servidores próprios 8137 (v9) e 8138 (v8, somente leitura) encerrados ao fim;
  Chrome 9224 e servidores 8126/8127 não tocados. Porta de debug própria 9336
  (e 9337 na sonda complementar).
- Evidências do executor preservadas intactas; minhas evidências estão na
  subpasta própria `evidencias/v9/auditoria/`.
