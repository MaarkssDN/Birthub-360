# Parecer de auditoria independente — Landing Birth Hub 360° v7

**Auditor:** Silas (Agente 09) — auditor independente; não implementou nada desta versão.
**Alvo:** `~/workspace/Birth-Hub-360-Landing-v7/index.html` (1.356 linhas, 110.986 bytes)
**Data da auditoria:** 2026-12-06
**Veredito: APROVADO COM RESSALVAS**

Nenhum P0 foi encontrado. Dois P1 abertos impedem o veredito APROVADO pleno;
nenhum deles bloqueia por si só a liberação como proposta externa, desde que
registrados e com dono e prazo — ver "Condições para liberação".

---

## 1. Método e ambiente (trabalho próprio, não reuso do relatório do executor)

- Li integralmente os dois briefings (`BIRTHUB360_GUIA_VISUAL_LIGHT_9_709y.html`
  e `PROMPT_EVOLUCAO_LANDING_BIRTHUB360__1__8_k0as.html` — conteúdos idênticos),
  `README.md`, `index.html` (1.356 linhas, lido por completo),
  `STORYBOARD-VIDEO-60S.md`, `evidencias/v7/CHECKPOINTS.md`, `CONTRASTE.md`,
  `TESTES.md` e as screenshots do executor.
- Base de comparação lida: v6 (`Birth-Hub-360-Landing-v6/index.html`, 830 linhas)
  e os documentos oficiais em `Birthub-360-study/` — `PRODUCT.md`, `DESIGN.md`,
  `BIRTHUB360_CATALOGO_FUNCIONALIDADES.csv`, `BIRTHUB360_CONTRATOS_AGENTES.md`,
  `BIRTHUB360_CONTRATOS_INTEGRACAO.md`, `BIRTHUB360_CRITERIOS_ACEITE.md`,
  `BIRTHUB360_DECISOES_PRODUTO.md`, `BIRTHUB360_JORNADAS_OPERACIONAIS.md` e
  `landing/src/App.tsx` (código oficial da landing).
- Rodei minha própria suíte via Chrome DevTools Protocol (driver Node sem
  dependências, escrito para esta auditoria; Chromium do cache do Playwright,
  `chromium-1248`, Linux, servidor `python3 -m http.server 8123`):
  **147 verificações no primeiro passe + 3 retestes focados** (contraste com
  composição alfa correta, vídeo com clique real e `play()` com ativação de
  usuário, feed-bar em 320/360/390 px). Resultado bruto em
  `evidencias/v7/AUDITORIA-SILAS-RESULTADOS.json`.
- **Nota metodológica honesta:** 9 dos 14 "FAIL" do meu primeiro passe eram
  artefatos do meu próprio script de medição (fundo translúcido tratado como
  opaco; painel de módulos vazio no momento da medição; comparação de string
  de cor com formatação diferente; `play()` sem gesto bloqueado pela política
  de autoplay; `ERR_ABORTED` do próprio `mailto:`). Todos foram isolados e
  re-testados com o método corrigido antes de concluir qualquer achado —
  nenhum deles virou item deste parecer. O que está abaixo como P1/P2 foi
  confirmado em reteste independente do primeiro script.

## 2. O que eu mesmo verifiquei e CONFIRMO

### 2.1 Estrutura e acessibilidade básica
- Hierarquia: **1× `<h1>`, 15× `<h2>`, 9× `<h3>`, 0 títulos de seção em
  `<div>`**, sem IDs duplicados. Landmarks `header`/`main`/`footer` presentes,
  skip link presente.
- Tema padrão **light**; `meta theme-color #F4F7FB`; toggle vai para dark
  (meta `#0D0D0D`, `localStorage birthhub_theme=dark`) e **persiste após reload**.
- Menu móvel @390 px: botão visível, `.nav-link` oculto, abre com
  `aria-expanded="true"`, foco vai para o primeiro link, link "Entrar"
  presente, **Escape fecha e devolve o foco ao botão** — tudo verificado por
  interação real, não por leitura de código.
- Abas de perfil: Closer abre, Seta direita vai para Gestão, Home/End
  funcionam, `aria-selected`/`hidden` coerentes.
- Reveal: 13/13 seções entram após rolagem completa; `prefers-reduced-motion`
  deixa reveal visível e pausa o feed; barra de progresso atualiza ao rolar
  (80% na metade da página).
- Zero erros de console, zero exceções JS, zero respostas HTTP ≥ 400, zero
  dependências remotas em toda a sessão.

### 2.2 Contraste (re-medição própria, WCAG 2.2 AA)
- Medi **~40 pares no tema claro e ~30 no escuro** via `getComputedStyle`
  (cor do texto + fundo efetivo com composição alfa correta), critério 4,5:1
  (texto normal) / 3:1 (texto grande). **Todos passam.**
- Pares críticos no claro: `.dor-h` 5,95:1; `.agents-h` 7,76:1; `.gov-h`
  7,32:1; `.dojo-h`/`.story-h`/`.faq-sec h2` 6,07:1; `.sim-h` 7,32:1;
  `.lead` 9,39:1; `.stat .c/.p/.g/.i` 6,52/6,39/7,87/8,34:1; `.closing h2`
  5,95:1; `.summary-main strong` 6,07:1. No escuro, os mesmos títulos medem
  5,65–11,92:1 (neon sobre `#0D0D0D`). Os 17 pares do `CONTRASTE.md` do
  executor estão corretos; medi pares adicionais (corpo, `small` do Copiloto,
  timeline, status, `dd`/`dt` do painel, notas) — todos ≥ 4,5:1.
- Exceção confirmada e já declarada pelo executor: placeholder dos inputs
  com contraste efetivo **3,19:1** — ver P2-1.

### 2.3 As duas correções autorizadas — CORRIGIDAS e separadas do código oficial
1. **`--tick` (anel orbital):** definido nos dois temas —
   `index.html:27` (escuro, `rgba(200,208,238,.42)`) e `:41` (claro,
   `rgba(30,45,110,.38)`); usado em `:650-651`. Ticks visíveis em screenshot
   1440 claro e escuro. Na v6, confirmei que `--tick` era usado e **não
   definido** (defeito real).
2. **Lista de módulos espremida:** cada `<li>` agora tem `<code>P01</code>`…
   `<code>M11</code>` na coluna de 64 px e o nome na coluna larga
   (medição: código à esquerda do nome em todos os 11 itens; nomes inteiros,
   sem quebra espremida — conferido também em screenshot a 320 px). Na v6,
   confirmei o defeito (grid de 2 colunas com 1 único span).
- As correções estão declaradas no README ("Correções autorizadas dos 2
  defeitos oficiais") e marcadas no CSS; o código oficial reproduzido não foi
  reescrito às escondidas — a correção do `.tag` está na "camada das regras do
  Marcelo" (`index.html:582`, com comentário explicando o motivo).

### 2.4 Gap de centralização do hero — CORRIGIDO
- Medido por `getBoundingClientRect` nas 3 linhas do `<h1>`, nos dois temas,
  a 1440 px: **desvio do centro conjunto (palavra + tag) = 0 px; gap
  palavra→tag = 16 px** nas 3 linhas, claro e escuro. Antes, segundo o
  executor, o gap era 103 px. Confirmado visualmente nas screenshots
  `silas-1440-light.png`, `silas-1440-dark.png` e `silas-390-light.png`.

### 2.5 Sandbox, módulos, Dojo, simulador, FAQ, formulário, vídeo, feed
- **Sandbox:** troca para #1038 (ICP 88/100, Qualificação) e #1051
  (Negociação, PROP-2026-0042-V1); Aprovar desabilita os dois botões e
  registra evento na timeline; Rejeitar idem com texto distinto; Reset
  restaura #1042 e reabilita. Badge `SIMULAÇÃO` persistente; fonte rotulada
  como simulada em todas as recomendações.
- **Explorador de módulos:** P05 abre painel com Finalidade, Funcionalidades
  verificadas, Conexões e Benefício; segundo clique fecha; resumo expansível
  alterna "Ver arquitetura" / "Ocultar arquitetura".
- **Dojo:** "Oferecer desconto" mostra Escuta **42/100** com rótulo de valores
  fictícios; "Investigar" mostra Clareza 82/100.
- **Simulador:** padrão **156 h/mês · R$ 10.920** — conferi a conta
  independentemente em Python: `15·8·30/100·52/12 = 156,0` e `156·70 =
  10.920`. 30 pessoas → 312 h/mês · R$ 21.840; custo R$ 100 → R$ 31.200.
  Premissas visíveis e aviso "não é ROI comprovado" presentes.
- **FAQ:** abre e exibe resposta.
- **Formulário:** inválido mostra erros inline, `aria-invalid` e foco no
  primeiro campo (`demo-nome`); válido gera `mailto:?subject=…` com nome,
  e-mail e empresa reais digitados; status "Abrindo seu aplicativo de e-mail
  com a solicitação pronta…" — **sem sucesso fingido**. O único
  `net::ERR_ABORTED` da sessão foi rastreado até a própria navegação
  `mailto:`, não é asset quebrado.
- **Vídeo:** `ffprobe` independente — h264, **1536×576, 10,000 s,
  5.056.073 bytes** (confere com o README; o README da v6 dizia 1280×720 e a
  v7 corrigiu). Sem `autoplay`/`loop`, `preload="none"`, controles e poster
  presentes; `load()` → `readyState` 4, duração 10 s; `play()` com ativação
  de usuário → toca e `currentTime` avança (1,24 s em 2 s). Transcrição
  presente (397 caracteres no primeiro parágrafo) e abre. Vídeo de 45–60 s
  **não afirmado como existente em lugar nenhum**: a página diz "não
  produzida", o storyboard traz o aviso em destaque e o README registra o
  bloqueio.
- **Feed:** renomeado para "ATIVIDADE DEMONSTRATIVA · DADOS FICTÍCIOS · SEM
  STATUS AO VIVO" (zero ocorrências de "AGORA" no texto); Reproduzir/Pausar
  funcionam a 1440 px.
- **Overflow:** `scrollWidth == innerWidth` em 320/360/390/768/1024/1440/
  1920 px e em 720 px (≈ zoom 200%). `overflow-x:hidden` não existe no
  `body`; a causa (anel `right:-14px`) está contida com `overflow:clip` no
  `.stagewrap` (`index.html:59`). **Ressalva:** o teste por `scrollWidth`
  não detecta conteúdo cortado dentro de `overflow:hidden` — ver P1-1.

### 2.6 Conteúdo — nada inventado pela v7 (conferido fonte a fonte)
| Afirmação na página | Verificação |
|---|---|
| 20+ conectores; 100% ações de IA auditadas | Herdado do código oficial `landing/src/App.tsx:332,336` e da v6 — não é invenção da v7 |
| ICP 88/100 | Consta nos docs de marca do estudo (`identidade-do-produto.md`, J03: "ICP Score 88/100") e no exemplo do briefing |
| PROP-2026-0042 / PROP-2026-0042-V1 | Uso coerente e consistente entre sandbox (#1042, #1051) e timeline |
| 5 agentes: Scout/Enrich/Prior/Forecast/Coach + contratos `hunterProspecting.agent`, `dataEnricher.agent`, `crm.agent`, `forecast.agent`, `learning.agent` | Nomes, IDs e propósitos conferem verbatim com `BIRTHUB360_CONTRATOS_AGENTES.md` (§02, §03, §04, §07, §08); enxame de 24 agentes confirmado no mesmo documento |
| "Simulação Monte Carlo" (Forecast) | Consta em `CONTRATOS_AGENTES.md:124` |
| 11 módulos P01–P08 + M09–M11, nomes exatos | Conferem com `BIRTHUB360_CATALOGO_FUNCIONALIDADES.csv` (11 pilares); "ProspectingHub 7 fontes" e conector Bitrix24 com idempotência também conferem (P02-FN-001, P07-FN-003) |
| RLS multi-tenant, LGPD, trilha de auditoria | Compatível com os docs oficiais; apresentado como arquitetura, sem afirmação categórica de certificação |
| SLA 15 min; Bitrix <800 ms | **Não exibidos na página** — o README os cita como números oficiais; conferi a origem: SLA 15 min existe (`DECISOES_PRODUTO.md:64`, suporte 24/7 p/ incidentes críticos; `JORNADAS_OPERACIONAIS.md:121`, primeiro contato inbound). "Bitrix <800 ms" é uma leitura frouxa: `docs/SRE.md:19` traz 800 ms como **limiar de alerta de P95**, não como latência medida/garantida — como não está na página, não é defeito da entrega; fica o registro para não usarem esse número em material futuro sem medir |
| Preços | Nenhum preço de plano/tier na página; os únicos valores em R$ são do simulador (hipótese ajustável, rotulada) e da narrativa fictícia da Ana (ver P2-2) |
| Vídeo 60 s | Declarado como não produzido em 3 lugares (página, storyboard, README) |
| Simulação apresentada como real | Não encontrada nenhuma ocorrência; SIMULAÇÃO / ilustrativo / fictício / demonstrativo rotulados em sandbox, vídeo, Dojo e feed |

## 3. Achados

### P0 — nenhum
Nenhum item P0 aberto. O P0 do briefing sobre o formulário (sem
destinatário/endpoint) segue tratado pelo fallback que o próprio briefing
prevê (§6 P0): modo demonstrativo explícito, sem coleta real e sem sucesso
fingido, com o bloqueio registrado na página (`block-note`) e no README.
Não há P0 de contraste, mobile ou conteúdo nesta versão.

### P1
- **P1-1 — Barra do feed corta controles e badge em telas estreitas.**
  `.feed-bar` (`index.html:290`) é `display:flex` sem `flex-wrap`, dentro de
  `.feed{overflow:hidden}` (`:289`). Medido por `getBoundingClientRect`:
  - 320 px: `.feed-controls` visível 98/164 px — o botão **Pausar fica com
    ~9 px visíveis, praticamente inalcançável**; badge `.sim` "auditável"
    visível 0/102 px (totalmente cortado).
  - 360 px: controles 136/164 px (Pausar cortado em ~28 px); badge 0/102 px.
  - 390 px: controles íntegros (164/164 px); badge 0/102 px.
  O executor declarou "sem overflow" com base apenas em `scrollWidth ==
  innerWidth` — o teste não detecta corte dentro de `overflow:hidden`. O
  efeito é o mesmo que o briefing proíbe ("não mascarar falhas via
  overflow-x:hidden"): conteúdo funcional cortado sem rolagem. O requisito
  P1 do briefing ("oferecer replay/pausa se animado") fica parcialmente
  inacessível justamente nas larguras 320/360 que o briefing lista.
  **Correção sugerida:** `flex-wrap:wrap` na `.feed-bar` (ou ocultar o badge
  "auditável" e o texto "DADOS FICTÍCIOS" abaixo de 599 px) e re-medir
  320/360/390.
- **P1-2 — Promessa de retorno em 1 dia útil contradiz o bloqueio registrado
  na própria página.** `index.html:639` (`.demo-note`): "Sessão guiada de 30
  minutos · sem compromisso · **resposta em até 1 dia útil**." O mesmo texto
  vai no corpo do `mailto:` (`index.html:1348`). Ao mesmo tempo, o
  `block-note` da página e o README afirmam que não existe destinatário e
  que se deve aguardar o Marcelo informar o contato "**antes de qualquer
  promessa de retorno**". Com `mailto:` sem destinatário, ninguém pode
  responder em 1 dia útil — a promessa é inexequível nesta entrega.
  A frase é herdada verbatim do código oficial (`App.tsx:273,857`), por isso
  é P1 e não P0 nem invenção da v7; mas a v7 a manteve **junto** com a
  declaração de bloqueio, criando contradição interna no artefato.
  **Decisão do Marcelo:** remover a promessa (e do corpo do mailto) ou
  mantê-la conscientemente como texto oficial — não deixar as duas
  afirmações convivendo sem decisão registrada.

### P2
- **P2-1 — Placeholder dos inputs com contraste efetivo 3,19:1**
  (`index.html:314`, `--muted` com `opacity:.7` sobre `#F4F7FB`; medido por
  mim). Abaixo de 4,5:1, mas todos os campos têm `<label>` visível — o
  executor já o registra como ressalva em `CONTRASTE.md`. Sugestão: subir a
  opacidade para 1 ou escurecer `--muted` no placeholder.
- **P2-2 — "+R$ 180 mil" na história da Ana e no feed.** Valor específico
  dentro de narrativa fictícia (história) e de evento simulado (feed, sob
  rótulo "DADOS FICTÍCIOS"). Herdado verbatim do oficial (`App.tsx:711,744`)
  — não é invenção da v7. Registro para o Marcelo decidir se quer zerar
  números fictícios ou mantê-los como narrativa ilustrativa.
- **P2-3 — Título da seção de módulos é `<strong>` dentro de `<summary>`**
  (`index.html:868`), não `<h2>`: a seção fica fora da outline de títulos.
  Exceção documentada pelo executor com justificativa HTML válida (`<h2>`
  dentro de `<summary>` seria inválido). Aceitável; fica o registro.
- **P2-4 — HTML estático do botão de tema com `aria-label`/`aria-pressed`
  invertidos** (`index.html:609`: "Ativar tema claro" + `pressed="true"` com
  tema claro). O JS corrige no carregamento — verifiquei: após o load, label
  "Ativar tema escuro", `pressed="false"`. Afeta só o HTML sem JS / primeiro
  paint. Corrigir o valor inicial no HTML.
- **P2-5 — Botão flutuante "Continuar ↓" cobre conteúdo ao rolar.**
  Observado em screenshot a 320 px cobrindo o texto "Mobile & Field Sales"
  da lista de módulos. Comportamento transitório de botão fixo; considerar
  ocultá-lo próximo ao fim da página.

## 4. O que eu NÃO consegui verificar (não afirmar como verificado)

- **Leitor de tela** (NVDA/VoiceOver): nenhum disponível neste ambiente.
  Estrutura semântica, labels, `aria-live` e foco foram verificados por
  inspeção e interação, não por leitura assistiva real.
- **Windows real e navegadores fora do Chromium:** não homologado aqui
  (mesma limitação do executor).
- **LCP / CLS / INP:** não medidos; o executor corretamente não os declara.
- **Zoom 200% com tecnologia assistiva:** testei apenas a aproximação por
  viewport de 720 px CSS (sem overflow); não é o teste completo do briefing.
- **Envio real do formulário e rota `/login`:** não testáveis sem
  destinatário/endpoint e sem ambiente integrado — verificado apenas a
  geração do `mailto:` e a ausência de sucesso fingido.
- **Toggle nativo do vídeo por clique no headless:** o clique sintético
  (CDP) **chega** ao elemento (`click` dispara, `userActivation.isActive =
  true`) e `play()` com essa ativação **funciona** (toca, `currentTime`
  avança, `readyState` 4), mas o toggle nativo dos controles embutidos não
  iniciou a reprodução neste Chromium headless — nem no centro do vídeo nem
  no botão play da barra. Não há código da página entre o clique e o
  elemento (nenhum listener, nenhum overlay), e o arquivo decodifica
  normalmente; atribuo a quirk do headless, não a defeito da página — mas
  fica registrado como **não verificado por clique real em navegador
  comum**, a confirmar na homologação humana.

## 5. Observações sobre a evidência do executor

- `TESTES.md` e `CONTRASTE.md` se sustentam no essencial: re-medi todos os
  17 pares de contraste (valores conferem), re-executei sandbox, módulos,
  abas, Dojo, simulador, formulário, menu e tema — todos reproduzem.
- Duas lacunas metodológicas do executor, ambas corrigidas por mim neste
  parecer: (a) o teste de overflow usou só `scrollWidth`, que não detecta
  corte dentro de `overflow:hidden` — foi assim que o P1-1 passou
  despercebido; (b) o contraste no tema escuro foi verificado só por
  amostragem — medi ~30 pares no escuro, todos passam.
- O "FAIL aparente" da hierarquia em `TESTES.md` está explicado de forma
  plausível (seletor do teste casava os próprios `<h2>`) e minha contagem
  independente confirma 1/15/9.
- O executor declarou corretamente o que não mediu (LCP/CLS/INP, leitor de
  tela, Windows, zoom 200%) — não há declaração de conformidade total
  indevida.

## 6. Condições para liberação

1. **Corrigir P1-1** (`.feed-bar` em 320/360 px) e re-medir as três larguras
   com `getBoundingClientRect` dos filhos, não só `scrollWidth`.
2. **Decidir P1-2** com o Marcelo (remover a promessa de 1 dia útil ou
   mantê-la como texto oficial) e registrar a decisão no README; enquanto
   não houver destinatário, a recomendação deste auditor é remover.
3. P2-1 a P2-5 podem ir para a próxima iteração, com registro — nenhum
   bloqueia a liberação como proposta externa.
4. Mantêm-se os bloqueios já declarados pelo executor e fora do escopo
   desta auditoria: sem destinatário/endpoint oficial para o formulário,
   vídeo de 45–60 s não produzido, `/login` só no ambiente integrado, sem
   homologação Windows, sem auditoria de leitor de tela. A liberação como
   **proposta externa** não depende deles; a adoção no produto oficial
   depende das decisões do Marcelo (G7) e da Agente 94 (Tess — Git/CI).

## 7. Artefatos desta auditoria

- Este parecer: `evidencias/v7/PARECER-SILAS.md`
- Resultado bruto da suíte (147 verificações): `evidencias/v7/AUDITORIA-SILAS-RESULTADOS.json`
- Screenshots próprias: `evidencias/v7/screenshots/silas-1440-light.png`,
  `silas-1440-dark.png`, `silas-390-light.png`, `silas-1440-light-full.png`,
  `silas-320-feed.png`
- Scripts de teste (não entregues, em `/tmp`): `silas_audit.mjs`,
  `silas_retest.mjs`, `silas_retest3.mjs`, `silas_vidclick*.mjs`,
  `silas_shot.mjs`

**Veredito final: APROVADO COM RESSALVAS** — trabalho sólido e
majoritariamente verificado de forma independente; corrigir P1-1 e decidir
P1-2 antes de apresentar a v7 como versão final ao Marcelo.
