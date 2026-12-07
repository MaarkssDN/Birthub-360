# Checkpoints v7 — ondas 1–5

## Onda 1 — Preflight + P0
**Feito:**
- Lidos antes de editar: briefing Light integral (18.481 caracteres) e
  briefing base (18.327), README v6, `index.html` (830 linhas), `PRODUCT.md`,
  `DESIGN.md`, contratos dos 24 agentes, catálogo funcional (11 módulos),
  jornadas operacionais.
- Base registrada: o `index (1).html` citado no briefing **não existe** aqui;
  base substituta é a v6 (registrado no README).
- `--lead`, `--lead-strong` e `--tick` definidos nos dois temas.
- Lista de módulos: código `P01`…`M11` na coluna de 64 px, nome na coluna
  larga (correção autorizada, declarada no README).
- Menu móvel acessível (botão, `aria-expanded`, Escape, retorno de foco,
  links funcionais incl. Entrar).
- Tokens semânticos de contraste por tema (`--acc-*`, `--err`, `--ok-text`);
  pares medidos (ver `CONTRASTE.md`).
- Formulário mantido em modo demonstrativo explícito (mailto), com o
  bloqueio “sem destinatário/endpoint oficial” registrado na página e no
  README.
**Arquivos tocados:** `index.html` (CSS + header + form).

## Onda 2 — Design system + header/hero + LIGHT como padrão
**Feito:**
- Default `data-theme="light"`; preferência salva respeitada; toggle persiste
  em `birthhub_theme`; `meta theme-color` acompanha.
- Títulos centralizados/coloridos com tons variados título × subtítulo.
- Aurora Glass com moderação; áreas de descanso mantidas.
- Hero: entrada 400–750 ms, ticks visíveis, CTAs “Experimentar a
  demonstração” / “Solicitar demonstração”.
- Barra de progresso de leitura + botão “Continuar ↓”.
- Estados foco/hover/active/disabled/loading padronizados.
- Correção da camada Marcelo: `.tag{margin-left:0}` — o `margin-left:auto`
  oficial anulava o `justify-content:center`; palavra + tag agora
  centralizam juntas (medido: gap 16 px, antes 103 px).
**Arquivos tocados:** `index.html` (CSS + header + hero + JS).

## Onda 3 — Sandbox / módulos / agentes
**Feito:**
- Sandbox funcional no plate: 3 oportunidades fictícias (#1042 Aurora,
  #1038 Farol, #1051 Vetor), pipeline com etapa atual, recomendação do
  Copiloto com fonte simulada rotulada, Aprovar/Rejeitar, timeline
  auditável, reset; badge SIMULAÇÃO persistente; nenhuma operação real.
- Explorador dos 11 módulos: lista da v6 como base; cada módulo abre painel
  com finalidade, funcionalidades, conexões e benefício (conteúdo do
  catálogo funcional oficial).
- Agentes: cards Scout/Enrich/Prior/Forecast/Coach com missão, entrada,
  saída, limites e aprovação; nomes validados contra os contratos oficiais
  (Hunter Prospecting, Data Enricher & QSA, Pipeline Health Inspector,
  Forecast Predictor, Seller Coach & Academy); correspondência declarada na
  página.
**Arquivos tocados:** `index.html` (plate, módulos, agentes, JS).

## Onda 4 — Narrativa / Dojo / simulador / mídia
**Feito:**
- Perfis SDR/Closer/Gestão como abas funcionais (teclado: setas, Home, End).
- Dojo interativo: objeção “A proposta está cara para este trimestre.”, 3
  respostas, feedback com 4 dimensões rotuladas e valores textuais,
  resultados fictícios rotulados.
- Simulador econômico com a fórmula do briefing; padrão 15 pessoas · 8 h ·
  30% · R$ 70/h → 156 h/mês · R$ 10.920; premissas visíveis; “não é ROI
  comprovado”.
- Vídeo: removidos autoplay + loop; `preload="none"`, controles, poster,
  transcrição e alternativa estática. Mp4 de 10 s mantido.
- `STORYBOARD-VIDEO-60S.md` criado (roteiro 0–60 s). Vídeo de 45–60 s **não
  produzido**.
**Arquivos tocados:** `index.html`, `STORYBOARD-VIDEO-60S.md` (novo).

## Onda 5 — Conversão / acessibilidade / performance
**Feito:**
- FAQ funcional (testado); formulário válido/inválido com mensagens claras e
  sem sucesso fingido (testado).
- Hierarquia: 1× `<h1>`, 15× `<h2>`, 9× `<h3>`; títulos em `<div>`
  convertidos (exceção documentada: título do `<summary>` de módulos
  permanece `<strong>` — `<h2>` ali seria HTML inválido).
- Landmarks, `aria-live` (sandbox, timeline, simulador, Dojo),
  `aria-current` na seção ativa, skip link.
- Feed renomeado para “ATIVIDADE DEMONSTRATIVA” com replay/pausa.
- Seletor `.p-cyan .principle h2` corrigido para `.principle.p-cyan h2`.
- Assets auditados: 0 requests com HTTP ≥ 400.
- `overflow-x:hidden` removido do `body`; causa real contida com
  `overflow:clip` no `.stagewrap`; quebra de títulos ≤ 360 px. Overflow
  testado em 320/360/390/768/1024/1440/1920 px: nenhum.
- Motion §5: reveal na viewport, microinterações 150–250 ms, pausa fora da
  viewport/aba oculta, `prefers-reduced-motion` respeitado (feed, vídeo,
  reveal) e `<noscript>` neutralizando o reveal sem JS.
- Performance: zero dependências remotas; vídeo sob demanda; LCP/CLS/INP
  **não medidos** (sem ambiente de laboratório) — não declarados.
**Arquivos tocados:** `index.html`; `evidencias/v7/*` (novos).
