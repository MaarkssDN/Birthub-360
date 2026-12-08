# Birth Hub 360° — Landing Page v9.1 (só os dois ajustes da v9.1)

Proposta externa e independente de evolução da landing do Birth Hub 360°,
construída sobre a v7 (ondas 1–5 + auditoria do Silas) e evoluída até a
v9.1. **O repositório oficial não foi alterado** — `PRODUCT.md` e
`DESIGN.md` proíbem alterar Landing/Login oficiais; adotar esta build é
decisão do Marcelo como sponsor.

Fonte oficial: repositório [`MaarkssDN/Birthub-360`](https://github.com/MaarkssDN/Birthub-360)
(commit `1aaebb8`, `landing/src/App.tsx` + `landing/src/n1.css`).
Briefing seguido: `BIRTHUB360_GUIA_VISUAL_LIGHT_9_709y.html` (versão Light —
modo claro como apresentação inicial; títulos e subtítulos consecutivos com
tons variados derivados da paleta oficial).

> **Nota sobre a base:** o briefing cita um arquivo `index (1).html` como ponto
> de partida. **Esse arquivo não existe neste ambiente.** A base substituta
> adotada foi a v6 (`Birth-Hub-360-Landing-Refatorada-v6`), que reproduz o
> código oficial ao pé da letra. Nada foi inferido a partir de um arquivo
> inexistente.

## O que mudou da v9 (v9.1 — só os dois ajustes)

Base: cópia integral da v9. Nenhuma outra alteração foi feita — headline,
matriz de tons, CTA, formulário mailto, simulador, sandbox e vídeo de 10 s
estão intactos, e o formulário NÃO foi conectado a nenhum
destinatário/endpoint. O vídeo de 45–60 s NÃO foi produzido (só o
storyboard, como na v9).

### Ajuste 1 — Cabeçalho: marca legível no claro (só CSS)

A assinatura horizontal da v9 é ilegível no tema claro (letras brancas
sobre `#F4F7FB`, 1,02–3,20:1). No desktop em tema **claro** a v9.1 volta
à composição da v8 — símbolo + nome em texto — ampliada em relação à v8
e com a assinatura horizontal oculta; no desktop em tema **escuro** a
assinatura horizontal oficial da v9 (~163×44 px) é mantida; no celular
(≤599 px) a composição compacta (símbolo 30 px + nome) segue igual nos
dois temas. Troca só por CSS (`html[data-theme]` + breakpoint); os SVGs
oficiais em `assets/brand/` não foram editados; o nome acessível do link
continua único (`aria-label="Birth Hub 360° — início"`, sem `title` nem
texto acessível duplicado).

- **≥768 px, claro:** símbolo 46 px, nome 21 px, gap 14 px (v8: 36 px /
  18 px / 12 px). Marca total 214,97 px de largura; folga até a navegação
  de 41,95 px a 768 px e 653,45 px a 1440 px.
- **600–767 px, claro:** composição compacta — símbolo 32 px, nome
  16 px, gap 10 px. A largura não comporta a marca ampliada junto com a
  navegação (442 px) nessa faixa. Nome com `white-space:nowrap`, em uma
  só linha em todas as larguras.
- **Contraste do nome no claro:** `var(--text)` `#33406A` sobre `#F4F7FB`
  = **9,39:1**; o `360°` em negrito (`#B81160`) = **5,95:1** — ambos ≥4,5:1
  (WCAG 2.2 AA).

### Ajuste 2 — Dojo: clique real volta a funcionar (uma linha)

O `.dojo-visual::before` (gradiente decorativo) cobria o widget inteiro
e interceptava os cliques — só o clique via código funcionava. A v9.1
aplica `pointer-events:none` **exclusivamente** a `.dojo-visual::before`.
Nenhuma outra regra do Dojo e nenhum JS foram alterados; botões, textos
de resposta, pontuações e dados simulados estão intactos.

### Verificação feita nesta entrega (v9.1)

Ver `evidencias/v9.1/execucao/RELATORIO-EXECUCAO.md` (diff linha a linha,
medidas e capturas) e `resultados-v91.json` (dados brutos).

- Cabeçalho medido no Chromium headless em 1440 / 1024 / 768 / 700 /
  640 / 622 / 601 px × claro/escuro e 390 px × claro/escuro: sem corte,
  sem sobreposição e sem rolagem horizontal de 640 px a 1440 px nos dois
  temas; nome em uma só linha e dentro do cabeçalho em todos os cenários;
  zero erros de console e zero exceções.
- **Ressalva medida (pré-existente na v9):** a 601–622 px há rolagem
  horizontal de 8–31 px nos DOIS temas — a navegação (442 px) + marca +
  padding já excedem a largura. A v9.1 no claro (scrollW 629–630) fica
  ligeiramente abaixo da v9 no escuro (scrollW 632–633) nas mesmas
  larguras; nenhuma largura que cabia na v9 deixou de caber.
- Dojo testado com **clique real de mouse via CDP**
  (`Input.dispatchMouseEvent`, nunca `.click()`): `investigar` →
  `aria-pressed=true`, feedback "Boa escolha demonstrativa: investiga
  antes de conceder…" e dimensões 82/91/78/85; `desconto` → anterior
  volta a `false`, feedback "Resposta demonstrativa fraca…" e 64/42/55/38;
  `valor` → 88/76/90/81. `elementFromPoint` no centro de cada botão
  retorna o próprio botão; `::before` com `pointer-events:none`
  confirmado por `getComputedStyle`.

## O que mudou da v7 (v8 — só os dois ajustes)

Base: cópia integral da v7. Nenhuma outra alteração foi feita.

### Ajuste 1 — Headline direto sobre o fundo claro + matriz de tons

- **Painel escuro do `h1` removido SÓ no tema claro:** sem `background`,
  sem borda, sem sombra, sem padding. A headline "Dados que conectam.
  Inteligência que decide. Execução que acontece." agora fica diretamente
  sobre o fundo claro `#F4F7FB`. No escuro, os neons originais sobre o
  fundo escuro foram mantidos. O painel escuro fica só para o centro de
  comando (`.plate`), que continua sendo o elemento escuro de destaque da
  primeira tela. Padding do hero no claro reduzido (34 px / 48 px).
- **Três linhas com ciano, íris e dourado escurecidos** (derivados da
  paleta oficial `#00D4FF` / `#8B7DFF` / `#FFC107` / `#FF2D9B`):
  `#007A99` (4,61:1), `#5B4EDB` (5,49:1) e `#8A5E00` (5,31:1) sobre
  `#F4F7FB`. As tags ("que conectam." etc.) usam a mesma cor da palavra,
  sem a pílula translúcida com neon claro. Candidatos descartados na
  medição: `#0284A8` (4,01:1) e `#9A6A00` (4,41:1) como texto normal.
- **Matriz de tons em todos os títulos/subtítulos seguintes:** cada seção
  tem uma combinação (h2 + subtítulo) derivada das quatro cores oficiais,
  sem repetir a combinação nem a cor do h2 em seções vizinhas. Ex.:
  Dor rosa/ciano, Agentes íris/dourado, Vídeo ciano/íris, Governança
  dourado/ciano, Dojo rosa/dourado, Papéis íris, Simulador dourado/íris,
  Módulos rosa, História ciano/dourado, FAQ íris/ciano, Demonstração
  rosa/íris, Encerramento dourado/ciano. Os h3 dos papéis (antes
  `--strong`, quase branco no escuro) agora usam um tom oficial por
  papel. Nenhum título branco ou preto. Matriz completa com todos os
  contrastes medidos em `evidencias/v8/MATRIZ-TONS.md` (39 pares no
  claro + 39 no escuro, todos em WCAG 2.2 AA).

### Ajuste 2 — Correção da contradição (promessa de resposta)

- **Mudança de decisão (registro histórico):** às 12:52 o Marcelo havia
  decidido MANTER o texto "resposta em até 1 dia útil" como texto
  oficial; às 13:19 ele determinou CORRIGIR a contradição antes de
  divulgar para captar clientes. A decisão de 13:19 prevalece — o texto
  foi REMOVIDO da página nesta v8. O P1-2 da auditoria do Silas está
  resolvido (ver "Pós-auditoria").
- **"Experimentar a demonstração" é agora A ação de conversão da
  página** (primária, única no hero, vai ao sandbox). "Solicitar
  demonstração" foi removido como CTA do hero. O CTA final do
  encerramento ("Agendar demonstração" → `#demo`) foi substituído por
  "Experimentar a demonstração" → `#sandbox`. Não resta nenhum link
  para `#demo` na página; os links "Demonstração" do menu apontam para
  o sandbox (`#sandbox`).
- **"resposta em até 1 dia útil" removido** do `.demo-note`, do corpo do
  mailto e de qualquer outro ponto da página (verificado por grep).
  `.demo-note` agora diz "Demonstração interativa local · nenhum envio
  externo." O subtítulo do formulário diz "Formulário demonstrativo ·
  nenhum envio externo · canal oficial de contato pendente." e o corpo do
  mailto termina com "Formulário demonstrativo — canal oficial de contato
  pendente. Nenhum envio externo."
- O formulário continua demonstrativo e sem sucesso fingido. O botão de
  envio foi relabelado para "Abrir solicitação no meu e-mail" (antes
  "Solicitar Demonstração Operacional") e a resposta do FAQ "Como
  funciona a demonstração guiada?" foi reescrita para descrever a
  demonstração interativa local, sem prometer sessão com especialista.
  Nenhum destinatário, endpoint ou contato foi inventado.

## Como abrir

```bash
cd Birth-Hub-360-Landing-v8
python -m http.server 8000
# abrir http://127.0.0.1:8000/
```

Também funciona abrindo `index.html` direto no navegador. Não precisa de
build, dependências nem internet: fontes (Sora, Inter, IBM Plex Mono),
logotipo oficial e o vídeo estão em `assets/` e são carregados localmente.
Sem JavaScript, o conteúdo aparece (regras de reveal são neutralizadas por
`<noscript>`); as interações (sandbox, abas, Dojo, simulador, menu) precisam
de JS.

## O que mudou da v6 (ondas 1–5)

### Onda 1 — Preflight + P0
- **Tokens definidos:** `--lead`, `--lead-strong` e `--tick` agora existem nos
  dois temas (antes eram usados sem definição). No claro: `--lead:#33406A`,
  `--lead-strong:#19234A`, `--tick:rgba(30,45,110,.38)`.
- **Lista de módulos corrigida (correção autorizada):** cada item agora tem o
  código do módulo (`P01`…`P08`, `M09`…`M11`) na coluna de 64 px e o nome na
  coluna larga, como o CSS original esperava. Nomes inteiros, sem quebra
  espremida. Ver “Correções autorizadas dos 2 defeitos oficiais” abaixo.
- **Menu móvel acessível:** botão “Menu” abaixo de 599 px (antes os links e o
  “Entrar” simplesmente sumiam). Abre/fecha com `aria-expanded`, Escape
  fecha e devolve o foco ao botão, links funcionais, “Entrar” presente no
  painel.
- **Contraste:** tokens semânticos por tema `--acc-cyan/--acc-pink/--acc-gold/
  --acc-iris` e `--err/--ok-text`. No claro usam variações escuras da mesma
  família (`#02648F`, `#B81160`, `#6E4B00`, `#4638B8`); no escuro mantêm o
  neon canônico. Todos os pares medidos estão em
  `evidencias/v7/CONTRASTE.md` — 17 pares verificados no navegador, todos
  ≥ 4,5:1.
- **Formulário:** não existe endpoint nem destinatário oficial (ver
  “Bloqueios”). Mantido o modo demonstrativo explícito da v6 (mailto abre o
  e-mail do visitante, sem sucesso fingido, sem coleta real), agora com
  validação inline (mensagens claras, `aria-invalid`, foco no primeiro erro)
  e com o bloqueio registrado na página e aqui no README.

### Onda 2 — Design system + header/hero + LIGHT como padrão
- **Claro é o padrão:** sem preferência salva, a página abre em claro;
  preferência salva em `birthhub_theme` é respeitada; o toggle persiste e o
  `meta theme-color` acompanha (`#F4F7FB` claro / `#0D0D0D` escuro).
- Títulos centralizados e coloridos mantidos, com **tons variados entre
  título e subtítulo consecutivos** derivados das quatro cores oficiais
  (matriz completa da v8 em `evidencias/v8/MATRIZ-TONS.md`; na v7 o
  subtítulo usava `--lead` azul-acinzentado), sempre com cores de leitura
  da paleta.
- Aurora Glass com moderação: halos só no hero e nos painéis escuros; áreas
  de descanso visual preservadas.
- Hero: entrada 400–750 ms, órbita com ticks agora visíveis, preview do
  centro de comando. CTA único conforme a v8: “Experimentar a
  demonstração” (vai ao sandbox); o CTA secundário “Solicitar
  demonstração” (ia ao formulário) foi removido na v8.
- **Barra de progresso de leitura** (topo, `role="progressbar"`) e botão
  flutuante **“Continuar ↓”** que rola para a próxima seção. Sem CTA
  repetido sem finalidade: o closing mantém um único CTA final.
- Estados padronizados: foco visível (anel íris), hover, active
  (`scale(.98)`), disabled (opacidade + `cursor:not-allowed`) e loading
  (`[aria-busy]`).
- **Correção da camada Marcelo:** o `margin-left:auto` do `.tag` anulava o
  `justify-content:center` da camada — palavra e tag do hero não estavam de
  fato centralizadas juntas (medido: gap de 103 px). Corrigido na camada
  Marcelo (`.tag{margin-left:0}`); medido após a correção: palavra e tag
  centralizadas juntas, gap de 16 px.

### Onda 3 — Sandbox / módulos / agentes
- **Sandbox funcional** (o plate do hero): 3 oportunidades fictícias
  selecionáveis — **#1042 Conta Aurora** (Proposta, 9 dias sem retorno),
  **#1038 Conta Farol** (Qualificação, ICP 88/100) e **#1051 Conta Vetor**
  (Negociação, PROP-2026-0042-V1). Pipeline, recomendação do Copiloto com
  **fonte simulada rotulada**, botões **Aprovar ação / Rejeitar** (decisão
  humana), execução simulada autorizada, **timeline auditável** e
  **Reiniciar**. Badge `SIMULAÇÃO` persistente. Nenhuma operação real,
  nenhum envio externo.
- **Explorador dos 11 módulos:** a lista da v6 continua como base; cada
  módulo é um botão que abre um painel com finalidade, funcionalidades
  verificadas (do catálogo funcional oficial), conexões e benefício.
  Funciona por clique, toque e teclado. O resumo expansível reflete
  aberto/fechado (“Ver arquitetura” / “Ocultar arquitetura”).
- **Agentes com contratos oficiais:** Scout, Enrich, Prior, Forecast e
  Coach ganharam cards com missão, entrada, saída, limites e aprovação.
  **Validação feita:** os apelidos da demonstração foram conferidos contra
  `BIRTHUB360_CONTRATOS_AGENTES.md` — os contratos oficiais são Hunter
  Prospecting (`hunterProspecting.agent`), Data Enricher & QSA
  (`dataEnricher.agent`), Pipeline Health Inspector (`crm.agent`), Forecast
  Predictor (`forecast.agent`) e Seller Coach & Academy (`learning.agent`).
  A página declara essa correspondência; nada é apresentado como capacidade
  real além do contrato.

### Onda 4 — Narrativa / Dojo / simulador / mídia
- **Perfis como abas funcionais:** SDR/BDR, Closer e Gestão/Founder com
  `role="tablist"`, setas do teclado, Home/End.
- **Dojo interativo:** objeção “A proposta está cara para este trimestre.”
  com 3 respostas (investigar, oferecer desconto, reforçar valor). Cada
  escolha mostra feedback do Coach com dimensões rotuladas (Clareza,
  Escuta, Argumentação, Timing), barras com valor textual e interpretação.
  Valores fictícios de demonstração, sem avaliação enganosa.
- **Simulador econômico** com a fórmula do briefing: horas/mês = pessoas ×
  horas/semana × redução%/100 × 52/12; valor = horas/mês × custo/hora.
  Padrão do briefing: 15 pessoas · 8 h · 30% · R$ 70/h → **156 h/mês ·
  R$ 10.920**. Premissas visíveis e ajustáveis; aviso explícito de que não
  é ROI comprovado, economia líquida nem previsão de receita.
- **Vídeo:** removidos `autoplay` e `loop`; `preload="none"` (carrega sob
  demanda), controles, poster e **transcrição + alternativa estática** em
  `<details>`. Mantido o mp4 de 10 s da v6. **A versão de 45–60 s NÃO foi
  produzida** — entregue apenas roteiro e storyboard em
  `STORYBOARD-VIDEO-60S.md`.

### Onda 5 — Conversão / acessibilidade / performance
- FAQ funcional (details nativo, testado); formulário válido/inválido com
  mensagens claras e sem sucesso fingido (testado).
- **Hierarquia de títulos:** os títulos de seção que eram `<div>` agora são
  `<h2>` (1× `<h1>`, 15× `<h2>`, 9× `<h3>`). Exceção documentada: o título
  do resumo de módulos continua `<strong>` dentro de `<summary>` — um
  `<h2>` ali seria HTML inválido (summary só aceita phrasing content).
- Landmarks (`header`/`main`/`footer`), `aria-live` onde há atualização
  (status do sandbox, timeline, resultado do simulador, feedback do Dojo),
  `aria-current` na seção ativa da navegação, skip link.
- **Feed renomeado:** “FEED DE AGENTES · AGORA” + ponto pulsante saiu;
  agora é **“ATIVIDADE DEMONSTRATIVA · DADOS FICTÍCIOS · SEM STATUS AO
  VIVO”**, com botões Reproduzir/Pausar (pausa também quando a aba fica
  oculta).
- **Seletores corrigidos:** `.p-cyan .principle h2` → `.principle.p-cyan
  h2` (a estrutura real é `article.principle.p-cyan` — o seletor antigo
  nunca casava e os títulos dos princípios herdavam a cor do texto).
- **Overflow:** `overflow-x:hidden` removido do `body`. A causa real (anel
  orbital com `right:-14px`) foi contida com `overflow:clip` no
  `.stagewrap`; títulos do hero ganham quebra em ≤ 360 px. Testado sem
  overflow em 320/360/390/768/1024/1440/1920 px (ver `evidencias/v7/
  TESTES.md`).
- **Motion (§5):** reveal das seções na viewport (IntersectionObserver,
  600 ms), microinterações 150–250 ms, pausa fora da viewport e com aba
  oculta, `prefers-reduced-motion` respeitado inclusive no feed e no vídeo
  (e `<noscript>` neutraliza o reveal sem JS).
- **Performance:** zero dependências remotas; vídeo com `preload="none"` e
  poster; fontes e imagens locais. LCP/CLS/INP **não medidos** (sem
  ambiente de medição de laboratório configurado) — não declarados.

## Correções autorizadas dos 2 defeitos oficiais (v6 → v7)

A v6 reproduzia o código oficial ao pé da letra, inclusive seus dois
defeitos visíveis. A v7 corrige os dois, **de forma declarada e separada do
código oficial** (a correção é desta proposta externa; o repositório
continua intocado):

1. **Anel orbital sem ticks** — `--tick` era usada no SVG e nunca definida.
   Definida nos dois temas (`--tick`, ver Onda 1) e documentada aqui. Os
   ticks agora são visíveis (confirmado por leitura computada e screenshot).
2. **Lista de módulos espremida** — o CSS esperava duas colunas (código +
   nome) e o JSX renderizava só o nome, que caía na coluna de 64 px.
   Incluído o código do módulo (`P01`…`M11`, do catálogo oficial) como
   marcador legítimo da primeira coluna; o nome ocupa a coluna larga.

## O vídeo (arquivo real, da v6)

`assets/video/enxame-agentes.mp4` — 10 segundos, **1536×576** (medido com
ffprobe; o README da v6 dizia 1280×720), h264, 4,9 MB, gerado por IA a
partir da interface do enxame: os nós acendem, o log avança e aparece o
aviso de contrato assinado. Rotulado na página como ilustrativo — não é
gravação do produto. Poster: `assets/video/enxame-poster.jpg` (76 KB).

## Bloqueios (nada disso foi inventado para contornar)

- **Formulário sem destinatário/endpoint oficial.** Não existe contato
  oficial configurado para receber as solicitações. O envio abre o e-mail
  do visitante (mailto sem destinatário), sem coleta real e sem confirmação
  de recebimento. Registrado na página (abaixo do formulário) e aqui.
  **Aguardar o Marcelo informar o contato ou endpoint oficial.**
- **Vídeo de 45–60 s não produzido.** Só storyboard + roteiro
  (`STORYBOARD-VIDEO-60S.md`). Não afirmar que o vídeo existe.
- **Rota `/login`:** os links “Entrar” apontam para `/login`, destino real
  apenas no ambiente integrado; neste arquivo isolado não há autenticação
  (e não foi fingida nenhuma).
- **Sem Windows real e sem CI** neste ambiente: nada foi homologado em
  Windows; não há pipeline. Validação feita em Chromium headless no Linux
  (ver `evidencias/v7/TESTES.md`).
- **Sem preços:** tiers, cotas e minutos de voz continuam sendo propostas
  pendentes de aprovação executiva — não aparecem na página.
- **Auditoria independente (onda 6) feita:** parecer do Silas (Agente 09)
  em `evidencias/v7/PARECER-SILAS.md` — veredito **APROVADO COM RESSALVAS**
  (nenhum P0; 2 P1, 5 P2). O P1-1 foi corrigido após o parecer (ver abaixo);
  o P1-2 aguarda decisão do Marcelo (ver abaixo). **Na v8, o P1-2 foi
  resolvido** (ver "O que mudou da v7" e "Pós-auditoria").

## Inventário de assets (origem / licença / peso / status)

| Arquivo | Origem | Peso | Status |
|---|---|---|---|
| `assets/fonts/sora-latin.woff2` | Fonte Sora, do repo oficial (landing) | 34 KB | OK, local |
| `assets/fonts/inter-latin.woff2` | Fonte Inter, do repo oficial | 48 KB | OK, local |
| `assets/fonts/ibm-plex-mono-400/500/600.ttf` | IBM Plex Mono, do repo oficial | — | OK, local |
| `assets/brand/birthhub360-simbolo.svg` | Logotipo oficial | — | OK, em uso |
| `assets/brand/birthhub360-icone.svg` | Ícone oficial | — | OK, em uso |
| `assets/brand/birthhub360-logo-horizontal.svg` | Logo horizontal oficial | — | OK, presente (não usado na página) |
| `assets/brand/pillar-ai.jpg`, `pillar-hub.jpg` | Imagens de pilar, do repo oficial | — | OK, presentes (não usadas na página) |
| `assets/video/enxame-agentes.mp4` | Gerado por IA a partir da interface do enxame (v6) | 4,9 MB | OK, 10 s, ilustrativo |
| `assets/video/enxame-poster.jpg` | Quadro do vídeo (v6) | 76 KB | OK, poster |

Nenhum asset quebrado: 0 requests com HTTP ≥ 400 no teste (ver
`evidencias/v7/TESTES.md`). Nenhuma dependência remota.

## Arquivos

```
index.html                  — página completa (CSS + JS embutidos, 1354 linhas)
README.md                   — este arquivo
STORYBOARD-VIDEO-60S.md     — roteiro + storyboard do vídeo de 45–60 s (não produzido)
evidencias/v8/
  MATRIZ-TONS.md            — matriz seção → (h2 + subtítulo) com contrastes medidos
  medir-contraste.js        — script de medição WCAG usado para escolher as cores
  teste-cdp.mjs             — driver CDP (testes + screenshots, sem dependências)
  TESTES-V8.md              — comandos e resultados reais da v8 (112/112 PASS)
  screenshots/
    v7-antes-hero-1440-light.png — hero v7, claro (antes)
    v7-antes-hero-1440-dark.png  — hero v7, escuro (antes)
    v7-antes-hero-390-light.png  — hero v7, mobile claro (antes)
    v8-hero-1440-light.png  — hero v8, claro (depois)
    v8-hero-1440-dark.png   — hero v8, escuro (depois)
    v8-hero-390-light.png   — hero v8, mobile claro (depois)
    v8-full-1440-light.png  — página inteira v8, claro
    v8-full-1440-dark.png   — página inteira v8, escuro
evidencias/v7/
  CHECKPOINTS.md            — um checkpoint por onda (1–5)
  CONTRASTE.md              — pares medidos + ferramenta/cálculo
  TESTES.md                 — comandos e resultados reais
  PARECER-SILAS.md          — auditoria independente, onda 6 (APROVADO COM RESSALVAS)
  AUDITORIA-SILAS-RESULTADOS.json — 147 verificações do auditor
  RETESTE-POS-AUDITORIA.md  — reteste do coordenador (P1-1, P2-1, P2-4 corrigidos)
  screenshots/
    1440-light.png          — hero, tema claro
    1440-dark.png           — hero, tema escuro
    390-light.png           — hero mobile, tema claro
    1440-light-full.png     — página inteira, tema claro
    1440-dojo-simulador.png — Dojo + simulador com interação
assets/                     — fontes, marca e vídeo (ver inventário)
```

## Pós-auditoria (correções após o parecer do Silas)

- **P1-1 corrigido:** `.feed-bar` ganhou `flex-wrap:wrap` — retestado por
  mim (coordenador) com `getBoundingClientRect` a 320/360/390 px: todos os
  filhos 100% visíveis (controles 164/164 px, badge 102/102 px), sem
  overflow. Script e resultado em `evidencias/v7/RETESTE-POS-AUDITORIA.md`.
- **P2-1 corrigido:** placeholder dos inputs sem `opacity:.7` — contraste
  efetivo medido 6,19:1 no claro (antes 3,19:1).
- **P2-4 corrigido:** botão de tema no HTML estático agora traz
  `aria-label="Ativar tema escuro"` + `aria-pressed="false"`, coerente com
  o tema claro padrão (o JS já corrigia no load).
- **P1-2 — RESOLVIDO NA v8:** "resposta em até 1 dia útil" (`.demo-note`
  e corpo do mailto) era texto herdado verbatim do oficial
  (`App.tsx:273,857`), mas contradizia o bloqueio registrado (sem
  destinatário, ninguém pode responder em 1 dia útil). Decisão do
  Marcelo às 12:52: manter como texto oficial. **Decisão às 13:19:
  corrigir a contradição antes de divulgar** — a de 13:19 prevalece. Na
  v8 a promessa foi removida do `.demo-note`, do corpo do mailto, do
  subtítulo do formulário e da resposta do FAQ; "Experimentar a
  demonstração" passou a ser a única ação de conversão. Verificado por
  grep: nenhuma ocorrência restante de "1 dia útil" / "resposta em até" /
  "Sessão guiada" na página. Este registro histórico é o único lugar do
  README onde o texto antigo aparece, e apenas para documentar a
  mudança de decisão.
- **P2-2, P2-3, P2-5 registrados, não corrigidos nesta versão:** "+R$ 180
  mil" é narrativa fictícia herdada do oficial; título de módulos em
  `<strong>` dentro de `<summary>` é exceção documentada (`<h2>` ali
  seria HTML inválido); botão "Continuar ↓" já se oculta perto do fim
  da página (`scrollY < max-40`) e só cobre conteúdo transitoriamente.

## Verificação feita nesta entrega (v8)

- HTML validado por parser (sem tags abertas, sem IDs duplicados); JS
  validado com `node --check`; zero erros de console e zero exceções no
  Chromium headless.
- 112 testes automatizados via Chrome DevTools Protocol: **112 PASS**
  (ver `evidencias/v8/TESTES-V8.md`): 6× sem overflow (320–1440 px),
  5× texto livre da promessa, 4× CTA único/links, 2× h1 claro sem
  painel, 4× mailto honesto, 78× contraste no navegador, 3× tema,
  3× sandbox, 3× módulo/simulador/Dojo, 1× vídeo, 1× menu, 2× console.
- Contraste medido no navegador (39 pares no claro + 39 no escuro, todos
  em WCAG 2.2 AA — ver `evidencias/v8/MATRIZ-TONS.md`) e por script
  nominal (`evidencias/v8/medir-contraste.js`, 34/36 PASS — os 2 FAIL
  são candidatos descartados antes de aplicar).
- Screenshots em 1440 px (claro/escuro) e 390 px (claro) do hero antes
  (v7) e depois (v8), mais página inteira nos dois temas, conferidos
  visualmente.

Verificação da v7 (ondas 1–5, 53 testes, 52 PASS + 1 re-verificado):
`evidencias/v7/TESTES.md`.

## Matriz requisitos × resultado (briefing §3 A–K + P0/P1/P2)

| Requisito | Resultado |
|---|---|
| A. Header responsivo, tema, menu móvel, seção ativa | Feito — menu acessível <599 px, Entrar no painel, `aria-current` por scroll |
| B. Hero cinematográfico, 1 CTA, órbita, preview | Feito — CTA único “Experimentar” (sandbox), ticks visíveis, entrada 400–750 ms (v8: CTA secundário removido) |
| C. Sandbox: oportunidade, pipeline, recomendação com fonte, aprovar/rejeitar, timeline, reset, SIMULAÇÃO | Feito — 3 oportunidades fictícias, tudo rotulado |
| D. Problema e transformação (antes/depois) | Preservado da v6 (dor + história da Ana) |
| E. Ecossistema 360°: 11 módulos selecionáveis | Feito — explorador com painel (finalidade/funções/conexões/benefício) |
| F. Enxame de agentes validado | Feito — 5 cards com contratos oficiais validados |
| G. Experiência por perfil (abas) | Feito — SDR/Closer/Gestão com teclado |
| H. Dojo com feedback e dimensões | Feito — 3 respostas, 4 dimensões com valor textual, fictício rotulado |
| I. Simulador econômico com fórmula do briefing | Feito — 156 h/mês · R$ 10.920 no padrão; “não é ROI comprovado” |
| J. Governança (ciclo + evidências + limites) | Preservado da v6 (trilha, RLS, LGPD) |
| K. Conversão: FAQ, CTA final, formulário, canais, privacidade, autoria | Feito — FAQ testado, formulário validado, bloqueio registrado |
| P0 Formulário (mailto sem destinatário) | **BLOQUEADO** — modo demonstrativo explícito; aguardar contato oficial |
| P0 Mobile (nav some <599 px) | Corrigido — menu acessível com Escape e retorno de foco |
| P0 Contraste (cyan/gold ~1,65:1/1,52:1 no claro) | Corrigido — tokens semânticos, 17 pares medidos ≥ 4,5:1 na v7; 78 pares medidos na v8 (matriz de tons, WCAG 2.2 AA) |
| P0 Conteúdo e segurança | Validado — números oficiais mantidos na página (20+ conectores, 100% auditadas, ICP 88/100, PROP-2026-0042); SLA 15 min e Bitrix <800 ms são números oficiais válidos do estudo, não exibidos na página; sem métricas inventadas |
| P1 `--lead/--lead-strong/--tick` indefinidos | Corrigido — definidos nos dois temas |
| P1 Seletor `.p-cyan .principle h2` | Corrigido — `.principle.p-cyan h2` (e equivalentes) |
| P1 `.p-rail` com 1 span em 2 colunas | Corrigido — código do módulo na coluna de 64 px |
| P1 Resumo expansível aberto/fechado | Corrigido — texto “Ver/Ocultar arquitetura” |
| P1 Feed “AGORA” pulsante | Corrigido — “ATIVIDADE DEMONSTRATIVA” + replay/pausa |
| P1 Títulos em div, landmarks, aria-live, foco | Corrigido — h1/h2/h3 válidos, landmarks, aria-live, foco visível |
| P1 Assets relativos / `/login` | Auditado — 0 assets quebrados; `/login` mantido p/ ambiente integrado, sem fingir auth |
| P1 Overflow 320–1920 px sem máscara | Corrigido e testado — `overflow-x:hidden` removido; causa contida na origem |
| P2 Separação de componentes / metadados | Parcial — arquivo único mantido por decisão de entrega (HTML autocontido); metadados title/description preservados; sem domínio oficial para canonical |
