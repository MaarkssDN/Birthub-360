# Varredura ui/ — cores hardcoded e foco (Agente 33 Célia)

Base `8a023dd8`. Lote corrigido: `Card.tsx` (fundos `#16171B`/`#18191E`/`bg-white`
→ token `surface`, que já alterna claro/escuro; `CardDescription`
`#3B5A75`/`#94B3CD` → `text-ink-2`) e `Pagination.tsx` (botões de navegação
sem estilo de foco próprio e select/input com `focus:ring-1` → padrão dos
primitivos: `focus-visible:ring-2 ring-focus-ring` com offset em `surface`).
Diferença visual esperada: tom do fundo escuro do Card segue o token
(`#14141a` na base) e descrição segue o texto secundário oficial — conferir
no snapshot do CI.

## Registrado, não forçado neste lote

- Componentes showcase/decorativos com hex de marca e gradientes próprios
  (`BentoShowcase`, `HeroMockup`, `Gamified3DOrb`, `HolographicCard`,
  `OrbitRing`, `Glow`, `ClickSpark`, `DataFlowLines`, ícones 3D etc.):
  cor é a identidade da peça; migrar exige decisão visual por componente,
  não troca mecânica.
- `AiReasoningVisualizer`/`AiReasoningPipeline`: roxo `#7C3AED` e
  `#F8F9FF` hardcoded sem token equivalente claro (íris é `#8B7DFF`);
  trocar muda a cor — decisão de design.
- `sign-in-page.tsx`: só consumido pelo demo, paleta gray/blue crua;
  pertence à frente landing/login, não ao lote ui/.
- `AIEmailGenerator`/`ModuleAgentWidget`: foco visível existe
  (`focus:ring-brand`), só não é `focus-visible`/token `focus-ring`;
  alinhar num lote próprio com aceite visual.
- Sombras `rgba(0,212,255,…)` restantes (showcase/decorativos e demais
  peças): tokenizar por componente com aceite visual.
- `AiReasoningVisualizer` roxo `#7C3AED` reconferido em 2026-12-13: sem
  token equivalente (`--iris` local é `#8b5cf6`, íris canônico `#8B7DFF`);
  mantido, decisão de design pendente.

## Lote sombras/tokens (sobre `d4e43820`)

`Card` (5 sombras), `CtaBanner` e `OrbitRing`: `rgba(0,212,255,α)` →
`color-mix(in srgb, var(--brand) α%, transparent)`, mesma geometria/alfa.
No escuro `--brand` é `#00d4ff` (idêntico); no claro a sombra passa a
seguir o `--brand` claro oficial — mudança visual consciente, conferir
no snapshot do CI.

## Lote reduced-motion (sobre `41c5d0ea`)

CSS global (`globals.css`) já zera durações de animação/transição CSS em
`prefers-reduced-motion: reduce`; a lacuna era framer-motion (JS, fora do
CSS). Corrigidos com `useReducedMotion`: `Toaster` (sem deslize/layout,
duração 0), `Tooltip` (sem escala/deslize), `BlockedState` (sem escala) e
`VisualState` (PulseLoader infinito para; ping/pulse/spin com
`motion-reduce:animate-none`). Visual intacto p/ quem não pede redução.
Restantes registrados p/ lotes futuros: framer sem reduced em
`AiReasoningPipeline`, `AiReasoningVisualizer`,
`OperationalStateContainer` (prevalece branch da Ema)
e decorativos/showcase.

## Lote reduced-motion 2 (sobre `0cd54729`)

Fechados com `useReducedMotion`: ~~`ButtonGroup`~~ (pill ativa sem spring,
duração 0), ~~`GamificationWidget`~~ (barra de progresso e painel
expansível sem animação; feixe `animate-pulse` com
`motion-reduce:animate-none`), ~~`LiveStatsWidget`~~ (entrada e cards sem
deslize/escala/delay), ~~`ModulePlaceholder`~~ (sem deslize de entrada) e
~~`VoiceCommandWidget`~~ (painel sem deslize/escala; onda sonora infinita
para em altura fixa). Visual intacto p/ quem não pede redução. Restantes:
`AiReasoningPipeline`, `AiReasoningVisualizer`,
`OperationalStateContainer` (prevalece Ema) e decorativos/showcase.

## Lote reduced-motion 3 (sobre `de67a66a`)

Fechados com `useReducedMotion`: ~~`AiReasoningPipeline`~~ (conector e
detalhe sem animação de entrada, ping infinito do nó ativo não renderiza)
e ~~`AiReasoningVisualizer`~~ (sem avanço animado de passos — estado final
direto; pulse com `motion-reduce:animate-none`, escala/transições com
`motion-reduce:`). Roxo `#7C3AED` segue registrado sem forçar. Visual
intacto p/ quem não pede redução. Restantes: `OperationalStateContainer`
(prevalece Ema) e decorativos/showcase.

## Lote aria-label ícones (sobre `76f1297c`)

Varredura de botões só-ícone sem nome acessível em ui/ de uso real: a
maioria já tinha `aria-label` (58 ocorrências). Lacunas fechadas:
~~`QuickThemeToggle`~~ (só `title` → `aria-label` pt-BR com estilo atual),
~~`ThemeSwitcher`~~ (`aria-label` + `aria-pressed` por estilo, ícones
`aria-hidden`), ~~`IconButton`~~ (primitivo sem consumidores: `aria-label`
obrigatório no tipo, ícone em span `aria-hidden`) e ícones das setas do
`Carousel` com `aria-hidden`. Sem mudança visual/comportamento. Restantes
registrados: nenhum botão só-ícone sem nome em ui/ de uso real nesta base;
showcase/decorativos e `OperationalStateContainer` (prevalece Ema) fora.

## Lote labels inputs (sobre `49139d83`)

Varredura de campos (input/select/textarea) sem nome acessível em ui/ de
uso real: compostos já rotulados (~~BugReportButton~~, ~~AIEmailGenerator~~,
~~ModuleAgentWidget~~, ~~Pagination~~ com label associado). Lacuna fechada:
~~`CommandPalette`~~ input só com placeholder → `aria-label` pt-BR (a
semântica combobox segue no lote `d29eec1c`, fora desta base). Primitivos
`Input`/`Select`/`Textarea` dependem do consumidor p/ nome (label ou
aria-label); paridade de erro: ~~`Select`~~ e ~~`Textarea`~~ ganham prop
`error` → `aria-invalid` (como `Input`), mensagem via `aria-describedby`
do consumidor. Restantes registrados: `CyberInput` (deprecated, sem
consumidores), `v2/Input` (sem consumidores), `sign-in-page`/`StyleShowcase`
(showcase/demo) e consumidores fora de ui/ que usem primitivos sem label —
varredura própria por feature.

## Lote dialog a11y (sobre `df51197f`)

Varredura de diálogos/modais/drawers em ui/ de uso real: ~~`Dialog`~~ (25
consumidores) e ~~`Drawer`~~ (3) já completos via Radix (role=dialog,
aria-modal, labelledby/describedby, Esc, trap e retorno de foco).
Lacuna fechada: ~~`ConfirmDialog`~~ (16 consumidores) vira
`role="alertdialog"` com descrição ligada via `aria-describedby` e foco
inicial no Cancelar (Enter acidental não confirma destrutivo); `Dialog`
ganha props `alert`/`describedById`/`onOpenAutoFocus`. Restantes
registrados: `Modal` e `BottomSheet` sem consumidores nesta base
(candidatos a remoção/dedup), popovers não-modais fora do escopo.

## Lote tabs/menu a11y (sobre `824070d3`)

Varredura de tabs/menus/dropdowns em ui/: lacunas fechadas —
~~`TabNavCards`~~ (tablist nomeada, roving tabindex, setas/Home/End ativam),
~~`DropdownMenu`~~ (`aria-haspopup="menu"`, `useId`, setas/Home/End,
Esc fecha devolvendo foco, Tab fecha) e dots do ~~`Carousel`~~ (roving
tabindex + setas/Home/End). Sem mudança visual. Restantes registrados:
dots do Carousel sem `aria-controls` p/ slides (filhos opacos, sem id —
revisar padrão na publicação), tabs de feature fora de ui/
(IntelligenceHub, MesaTratamento, ProspectingHub, landing) — varredura
própria por feature; popovers não-modais fora do escopo.

## Lote switch/check a11y (sobre `f8aa0b7d`)

Varredura switch/checkbox/radio/toggle em ui/: não há primitivos
Checkbox/RadioGroup; toggles de seleção já usam `aria-pressed`
(ButtonGroup, AIEmailGenerator, KpiCard, CalendarHeatmap,
ClockCalendarWidget, ThemeSwitcher). Lacunas fechadas — ~~`Toggle`~~
(role=switch já presente; removido handler de teclado próprio que
duplicava o toggle no Espaço — ativação nativa do button; descrição
ligada via `aria-describedby`; foco no padrão ring-focus-ring/surface)
e ~~`Checklist`~~ (estado concluído só visual → texto sr-only
"(concluído)"). Restantes registrados: checkbox/radio de feature fora
de ui/ (varredura própria), `sign-in-page` showcase.

## Lote progresso a11y (sobre `9f767883`)

Varredura progresso/medidores/slider em ui/: nenhum `progressbar`,
`meter`, `slider` ou `input[type=range]` existia. Lacunas fechadas —
~~`GamificationWidget`~~ (barra de XP vira `role=progressbar` nomeada,
valuemin/max/now em XP e valuetext com %), ~~`CompareBar`~~
(`role=img` → `role=meter` por série, valuenow/max da maior série e
valuetext formatado) e ~~`FunnelBars`~~ (barra é decorativa dentro do
botão, que já anuncia rótulo+valor — `role=img` aninhado duplicava o
anúncio, vira `aria-hidden`). `ChannelDonut` já nomeado
(`role=img` com total + legenda textual acessível). Restantes
registrados: progresso/slider de feature fora de ui/ (varredura
própria), showcase/decorativos.

## Lote accordion/disclosure a11y (sobre `1df89ed9`)

Varredura accordion/disclosure/expansível em ui/: sem primitivo
Accordion/Collapsible. Lacunas fechadas — ~~`ContextualTip`~~
(`aria-expanded` sem `aria-controls` → região nomeada com id via
`useId`, foco padrão nos botões), ~~`GamificationWidget`~~ (painel de
missões ganha `aria-controls` + `role=region` nomeada, rótulo
abrir/fechar dinâmico) e ~~`ModuleAgentWidget`~~ (painel do copiloto
ganha `aria-controls` + região nomeada). `DropdownMenu` já completo
(lote tabs/menu). Restantes registrados: expansíveis de feature fora
de ui/ (varredura própria), showcase/decorativos (`sign-in-page`
show/hide senha).

## Lote navegação/landmarks a11y (sobre `48a8d42f`)

Varredura navegação/breadcrumb/paginação em ui/: sem primitivo
Breadcrumb (breadcrumb real vive em `layout/AppBreadcrumbs`, frente do
layout); `Pagination` já era `<nav aria-label="Paginação">`, mas duas
na mesma tela eram indistinguíveis — ganha prop `ariaLabel` opcional.
Lacunas fechadas — ~~`FloatingNavbar`~~ (nav desktop sem nome →
"Principal"; botão móvel ganha `aria-expanded`/`aria-controls` e
rótulo abrir/fechar; menu móvel vira `<nav>` nomeada "Principal
(móvel)"; foco padrão nos links). `ActionPlanSteps` já é `<ol>/<li>`
real. Restantes registrados: breadcrumb/stepper de layout e feature
fora de ui/ (varredura própria), showcase/decorativos.

## Lote tooltip/popover a11y (sobre `fc8cff17`)

Varredura tooltip/popover/hover-card em ui/: `Tooltip` já tinha
hover+foco+Esc e `role=tooltip` via floating-ui. Lacunas fechadas —
~~`Tooltip`~~ (`aria-describedby` próprio do filho apagava a ligação
com a dica pelo spread posterior e o id da dica era sobrescrito pelo
`getFloatingProps` — describedby apontava p/ id inexistente; agora
soma os dois ids e o id vai depois do spread; dica
alcançável pelo ponteiro com `safePolygon`, WCAG 1.4.13, sem
`pointer-events-none`), ~~`ToolTechPopover`~~ (backdrop era `<button>`
envolvendo o diálogo — botões aninhados em botão, HTML inválido;
vira div, Esc/foco já existiam, foco padrão no fechar) e rótulos
só-hover de ~~`BugReportButton`~~/~~`CopilotTrigger`~~/
~~`VoiceCommandWidget`~~ (aparecem também em foco de teclado,
`aria-hidden` pois o botão já tem `aria-label`, foco padrão;
voz ganha `aria-pressed`). Restantes registrados:
`AIContextPopover` sem consumidores (trigger span sem
haspopup/expanded e loading/erro sem status/alert — corrigir se
ganhar consumidor), dica do `CopilotTrigger` recortada pelo
`overflow-hidden` do próprio botão (mover p/ fora muda o visual —
decisão de design), tooltips de gráfico (recharts) e popovers de
feature fora de ui/ (varredura própria), showcase/decorativos.

## Lote alertas/live regions a11y (sobre `ae8173ef`)

Varredura alertas/banners/toasts/status em ui/: estados canônicos já
cobertos (BlockedState/VisualState/EmptyState role=status, ErrorBoundary
e erros de AIEmailGenerator/ModuleAgentWidget role=alert, LiveStatsWidget
status). Lacunas fechadas — ~~`Alert`~~ (tudo era `role=alert` assertivo,
inclusive sucesso/info; agora erro/aviso=alert, sucesso/info/brand=status),
~~`Toaster`~~ (contêiner retornava null vazio — live region nascia junto
com o conteúdo, anúncio inconsistente; agora sempre montado, ícone
aria-hidden; sucesso/info=status polite, erro=alert assertive já existia)
e ~~`CopyButton`~~ (sucesso só trocava aria-label do botão focado e falha
era só som; agora status persistente anuncia "Copiado!" e alert anuncia
"Não foi possível copiar"). Restantes registrados: banners/alertas de
feature fora de ui/ (varredura própria — muitos `<AlertTriangle>` com
texto de erro sem live region nas features), `AIContextPopover` sem
consumidores (loading/erro sem status/alert), showcase/decorativos.

## Lote tabelas/listas a11y (sobre `b7c84de6`)

Varredura tabelas/listas em ui/: `Table`/`DataTable` já semânticos
(th scope=col, caption, região rolável nomeada) e `Checklist`/`ActionPlanSteps`
já são ul/ol reais. Lacunas fechadas — ~~`VirtualTable`~~ (nome fixo
"Tabela de dados" duplicado na tabela e na área de rolagem, sem
`aria-colcount`; agora prop `ariaLabel`, colcount e `aria-busy` no
loading), ~~`Timeline`~~ (divs → ol/li, ícone decorativo aria-hidden),
~~`DealsGrid`~~ (div grid → ul/li, card h-full p/ manter o stretch) e
~~`CompareTable`~~ (rótulo da linha era td → th scope=row; separador de
grupo → th scope=rowgroup). Restantes registrados: `FindingsList` e
`StatsGrid` sem consumidores reais (lista div — corrigir se ganharem
consumidor), tabelas/listas de feature fora de ui/ (varredura própria),
showcase/decorativos.

## Lote imagens/avatares/ícones a11y (sobre `2caa023d`)

Varredura imagens/avatares/ícones em ui/: só dois arquivos com `<img>`
(`ModuleAgentWidget`, `sign-in-page` demo sem consumidor) e ícones de
marca/isométricos já `aria-hidden`. Lacunas fechadas —
~~`ModuleAgentWidget`~~ (avatar com `alt=agent.ariaLabel` duplicava o
nome já no `aria-label` do botão e no h3 do painel; agora decorativo
`alt=""`+`aria-hidden`, ponto de presença verde só-cor vira "(online)"
no rótulo do botão e ponto `aria-hidden`), ~~`TechToolLogo`~~ (logo SVG
decorativo ao lado do nome em texto sem `aria-hidden`; wrapper oculto e
foco padrão no botão) e ~~`CopilotTrigger`~~ (ponto de disponibilidade
só-cor; "(disponível)" no rótulo, ponto `aria-hidden`). Restantes
registrados: `sign-in-page` sem consumidor (imagem de fundo decorativa
com alt descritivo — corrigir se ganhar consumidor), imagens/avatares
de feature fora de ui/ (varredura própria), showcase/decorativos.

## Lote links a11y (sobre `fc388467`)

Varredura links em ui/: só dois arquivos com `<a>` real
(`AIEmailGenerator`, consumidor real no LeadDetailDrawer, e
`FloatingNavbar`, sem consumidor real fora de testes) e um único
`target="_blank"`. Lacunas fechadas — ~~`AIEmailGenerator`~~ (mailto
"Enviar" sem destino claro → aria-label "Enviar e-mail (abre seu
cliente de e-mail)"; WhatsApp em nova guia sem aviso → aria-label com
"(abre em nova guia)" e rel noopener noreferrer; ícones decorativos
aria-hidden; foco padrão nos três links) e ~~`FloatingNavbar`~~ (logo
link sem nome de destino → aria-label "voltar ao início"; foco padrão
no logo e nos links do menu móvel). Restantes registrados: links de
feature fora de ui/ (varredura própria — target=_blank sem aviso é
comum nas features), showcase/decorativos.

## Lote títulos a11y (sobre `2fedd512`)

Varredura hierarquia de títulos em ui/: `PageTitleCard` já aceita
`as=h1|h2`, `CardTitle` h3, widgets Gamification/LiveStats h3 com h4
aninhado coerentes, Dialog/Modal h2. Lacunas fechadas — ~~`Alert`~~
(título era h5 arbitrário dentro da live region, pulava níveis e
poluía o sumário; agora <p> mesmo visual), ~~`KpiCard`~~ (valor era
h3 — número solto no sumário e heading dentro de <button> com
onSelect é HTML inválido; agora <p>) e ~~`ContextualTip`~~ (título
da dica era h4 arbitrário conforme a tela hospedeira; agora <p>).
Restantes registrados: `ClockCalendarWidget` sem consumidor real
(h4 "Compromissos" é o único heading do widget — corrigir se ganhar
consumidor), `CardTitle` nível fixo h3 (prop de nível é decisão de
API), títulos de feature fora de ui/ (varredura própria),
showcase/decorativos (BentoShowcase/StyleShowcase/sign-in-page).

## Lote botões type/disabled (sobre `612daf2c`)

Varredura botões em ui/: todo `<button>` nativo já tinha
`type="button"` e AuroraButton/Fab/IconButton idem (props podem
sobrescrever). Lacunas fechadas — ~~`Button` v1~~ (primitivo com 83
importadores não tinha type padrão: dentro de `<form>` virava submit
acidental; agora `type="button"` por padrão, paridade com v2/Button,
submit explícito preservado, asChild sem injetar type) e
~~`Gamified3DOrb` não-interativo~~ (consumidor real GamificationWidget:
era botão desabilitado anunciado como controle morto; agora div
decorativa aria-hidden, interativo mantém botão nomeado; teste
existente atualizado). Restantes registrados: `BrandOrb`
não-interativo mesmo padrão (sem consumidor não-interativo hoje),
`CalendarHeatmap` sem consumidor real (células não-clicáveis como
botão desabilitado escondem a contagem do teclado), refresh do
OperationalStateContainer desabilita durante a sincronização (foco
cai p/ body — território da Ema, prevalece e589e043), botões de
feature fora de ui/ (varredura própria), showcase/decorativos.

## Lote form erros (sobre `1cda5ba8`)

Varredura formulários/erros em ui/: nenhum consumidor real usava a
prop `error` (só showcase/teste) e a mensagem de erro era
responsabilidade solta do chamador, sem ligação garantida.
Lacunas fechadas — ~~`Input`/`Select`/`Textarea`~~ ganham
`errorMessage` opt-in: mensagem renderizada (`text-danger`) e ligada
via `aria-describedby` (somada a um describedby existente), com
`aria-invalid` e borda de erro implícitos; sem `errorMessage`,
renderização idêntica à anterior. Restantes registrados:
`BugReportButton` campos `required` sem identificação visual de
obrigatório no rótulo (nativo anuncia no leitor de tela; asterisco
muda o visual — decisão de design), `sign-in-page` sem consumidor
(required/autocomplete a revisar se ganhar consumidor),
`CyberInput`/`v2/Input` sem consumidores (registrado no lote
labels), formulários de feature fora de ui/ (varredura própria —
mensagens de erro sem describedby são comuns nas features),
showcase/decorativos.

## Lote contraste-tokens (sobre 5fdf9c52)
- Calculado (luminância WCAG): `text-ink-2/70` claro/branco 3,59:1 e `text-ink-2 opacity-50` 2,34:1 reprovavam AA texto pequeno; `text-white/40` do NO_DATA era invisível no tema claro; placeholder `#F8F9FF/30` 2,63:1 reprovava. Corrigidos p/ ink-2 cheio (7,58:1 claro), placeholder /60 (6,8:1), ícone VolumeX /60→/80 (não-texto ≥3:1).
- Restante: `text-[#7C3AED]` ativo do AiReasoning (decisão de design já registrada), disabled:opacity-* (isento WCAG, estado inativo), contraste de feature fora de ui/ e showcase/decorativos (varredura própria), axe/visual no CI.

## Lote alvos-toque (sobre c0fc9b2e)
- WCAG 2.5.8 (≥24px): dots do Carousel eram 8px → botão min-h/min-w-6 com dot visual 8px dentro; chips de tom do AIEmailGenerator ~23px → min-h-6; expandir/fechar do ContextualTip e ButtonGroup sm no limite exato → mínimo garantido. IconButton sm 32px, Pagination e setas já ≥24px.
- Restante: alvos de feature fora de ui/ e showcase/decorativos (varredura própria), axe/visual no CI.

## Lote teclado-foco (sobre a591214e)
- Sem tabIndex positivo em ui/; outline-none sempre com anel substituto (exceto input do CommandPalette, foco indicado pelo contêiner, e sign-in-page sem consumidor). Lacunas fechadas: ramo `tilt` do BentoCard perdia role/tabIndex/Enter-Espaço do ramo normal e nenhum dos dois tinha anel de foco; linha clicável da VirtualTable sem anel e Enter/Espaço num controle interno disparava a linha (sem guarda de target); dispensar a ContextualTip jogava o foco p/ o body (agora vai ao próximo focável) e botão de ação sem anel.
- Restante: HolographicCard deprecated sem consumidor real do primitivo (onClick em div sem teclado — corrigir se voltar a uso ou remover), AIContextPopover sem consumidores (trigger span), Alert/Toaster fechar também derruba foco p/ body (mesmo padrão, lote próprio), teclado/foco de feature fora de ui/ e showcase/decorativos (varredura própria), axe/visual no CI.

## Lote foco-fechar (sobre 24d095c5)
- Fechar Alert/Toaster com o foco no botão derrubava o foco p/ o body (registrado no lote teclado-foco). Helper compartilhado `restoreFocusOutside` (mesmo padrão da ContextualTip): só age se o foco está dentro do elemento — próximo focável fora, ou o anterior; timeout/dispensa programática sem foco dentro não rouba foco. Alert restaura antes do onClose do pai; Toaster cobre botão, arrasto e timeout via dismissToast único.
- Restante: ContextualTip ainda usa a lógica inline própria (migrar p/ o helper quando tocar nela de novo), HolographicCard/AIContextPopover sem consumidores (registrados), foco ao fechar de feature fora de ui/ e showcase/decorativos (varredura própria), axe/visual no CI.

## Lote status-cor (sobre f173c925)
- Estado só por cor/ícone em uso real: tipo/canal da Timeline era ícone aria-hidden+cor (agora sr-only "WhatsApp:"/"Alerta:" etc.), tone melhor/pior da CompareTable era cor+negrito (agora sr-only), missão concluída do GamificationWidget era check+cor+line-through (agora sr-only "(concluída)").
- Restante: KpiCard `active` sem onSelect é ponto aria-hidden+title (com onSelect já é aria-pressed — anunciar se ganhar consumidor não-interativo), Badge/DealsGrid/LiveStats já têm texto, status-cor de feature fora de ui/ e showcase/decorativos (varredura própria), axe/visual no CI.

## Lote datas-numeros (sobre 343f2388)
- Nenhum `<time>` em ui/: timestamp da Timeline era texto solto → `<time>` com `dateTime` ISO opcional no item (sem ISO, renderiza igual). `R$ 123k` abreviado do LiveStatsWidget era lido sem o valor real → visual aria-hidden + moeda cheia sr-only; percentual usava ponto decimal (`12.5%`) → vírgula pt-BR. Valor do DealCard sem contexto → sr-only "Valor do negócio:".
- Restante: OperationalStateContainer mostra hora do stale sem `<time>` (território da Ema, prevalece e589e043), CalendarHeatmap aria-label com data ISO crua e ClockCalendarWidget sem `<time>` (ambos sem consumidor real — corrigir se ganharem), datas/valores de feature fora de ui/ e showcase/decorativos (varredura própria), axe/visual no CI.

## Lote carregamento (sobre a5cf3eb1)
- LoadingState canônico (feedback) e DataTable já anunciam (role=status + aria-busy); Button já tem aria-busy + spinner aria-hidden. Lacunas fechadas: Skeleton primitivo e compostos (Metric/Card/Table/List/Chart) eram divs sem aria-hidden — anúncio é do contêiner (LoadingState, CrmOverview com 5 MetricSkeleton sob um único role=status), skeleton não anuncia nem repete; Pagination tinha spinner aria-hidden sem anúncio → nav aria-busy + status sr-only persistente "Carregando…" (região sempre montada, anuncia uma vez); CommandPalette spinner de entidade sem aria-hidden/anúncio → aria-hidden + status sr-only persistente "Buscando…".
- Restante: VirtualTable tem aria-busy sem status de carregamento (paridade com DataTable — lote próprio), AIEmailGenerator/LiveStatsWidget spinner sem aria-hidden (texto visível muda, anúncio não garantido), ListSkeleton solto no RoleplayHistoryPanel sem contêiner status (feature), spinners/skeletons de feature fora de ui/ (CrmBoard, ProtectedRoute etc. — varredura própria), showcase/decorativos, axe/visual no CI.

## Lote spinners (sobre 0dac73d3)
- Restante do lote carregamento fechado: VirtualTable tinha aria-busy sem anúncio → status sr-only persistente "Carregando…" (paridade DataTable/Pagination) fora do role=table e linhas skeleton aria-hidden; AIEmailGenerator spinner sem aria-hidden e botão desabilitado trocando de texto não anunciado → spinner decorativo + status persistente com o texto de geração + aria-busy no contêiner; LiveStatsWidget idem → spinner/Wifi decorativos + status persistente "Conectando…" só na primeira carga (refresh de 60s não repete anúncio) + aria-busy.
- Restante: ListSkeleton solto no RoleplayHistoryPanel sem contêiner status (feature), spinners/skeletons de feature fora de ui/ (CrmBoard, ProtectedRoute etc. — varredura própria), showcase/decorativos, axe/visual no CI.

## Lote gráficos (sobre 1dcf76e4)
- Visualizações em uso real sem alternativa textual completa: FunnelBars era `<button>` focável sem ação (controle morto) → ul/li com proporção da barra sr-only "(N% do maior valor)"; legenda do ChannelDonut era divs com role=presentation e percentual com ponto decimal → ul/li e vírgula pt-BR (anel já era role=img nomeado com o total); meters do CompareBar nomeavam só a série (jul/ago) sem a métrica → "Métrica: série", e DeltaPill comunicava direção só por cor/sinal → sr-only "alta de/baixa de" + decimal pt-BR.
- Restante: CalendarHeatmap sem consumidor real (células não-clicáveis como botão desabilitado, data ISO crua no aria-label — corrigir se ganhar consumidor), tone ok/critical do FunnelBars só por cor (semântica do tone é do chamador), gráficos recharts/canvas de feature fora de ui/ (ex.: TrendChartCard — varredura própria), showcase/decorativos, axe/visual no CI.

## Lote motion-restante (sobre cd7a1b7c)
- Restante reduced-motion fora dos lotes 1–3: framer em ui/ já estava todo gated por useReducedMotion (29/30 arquivos; só OperationalStateContainer, território da Ema) e CSS global já zera duração/iteração. Lacunas JS fechadas: autoplay do Carousel (embla) avançava sem reduced-motion e sem pausa → plugin não registra quando reduce e pausa em hover/foco (stopOnMouseEnter/stopOnFocusIn, WCAG 2.2.2); confetti (canvas-confetti) do Gamified3DOrb e do AIEmailGenerator disparava ignorando a preferência → disableForReducedMotion; whileHover/whileTap do ModuleAgentWidget escalavam mesmo com reduce → undefined quando reduce.
- Restante: OperationalStateContainer framer sem reduced (prevalece Ema e589e043), ClockCalendarWidget relógio 1s sem consumidor real, Carousel sem consumidor real hoje (primitivo corrigido p/ quando ganhar), motion de feature fora de ui/ e showcase/decorativos (varredura própria), axe/visual no CI.

## Lote form-restante (sobre ede328a9)
- Varredura autocomplete/inputMode/type/required/fieldset/hint em ui/: nenhum autoComplete/inputMode; ButtonGroup já é fieldset/legend; primitivos tinham errorMessage ligada mas dica era responsabilidade solta do chamador. Lacunas fechadas: Input/Select/Textarea ganham `hint` opt-in renderizada e ligada via aria-describedby (somada a describedby existente e ao erro; sem hint, renderização idêntica); salto de página da Pagination (type=number) sem teclado numérico móvel nem faixa anunciada → inputMode=numeric, autoComplete=off e hint sr-only "Página entre 1 e N"; BugReportButton required só nativo sem identificação no rótulo → "(obrigatório)" sr-only nos dois rótulos (sem mudança visual; asterisco visível segue decisão de design) e autoComplete=off.
- Restante: AIEmailGenerator/ModuleAgentWidget/CommandPalette campos gerados/busca sem autoComplete=off (CommandPalette reconciliar com lote combobox d29eec1c na publicação), sign-in-page/CyberInput/v2/Input sem consumidores, formulários de feature fora de ui/ (autocomplete/inputMode/hint — varredura própria), showcase/decorativos, axe/visual no CI.

## Lote autofill (sobre 12edf581)
- Restante do form-restante: campos de conteúdo gerado/conversa em uso real sem autoComplete — assunto/corpo/mensagem do AIEmailGenerator e campo de conversa do ModuleAgentWidget ganham autoComplete=off (autofill do navegador não deve sugerir dado pessoal em texto gerado p/ cliente nem em instrução ao copiloto). Inputs ui/ restantes conferidos: primitivos repassam props do chamador, Pagination/BugReportButton já off.
- Restante: CommandPalette sem autoComplete=off (reconciliar com lote combobox d29eec1c na publicação), sign-in-page/CyberInput/v2/Input sem consumidores, autofill de feature fora de ui/ (varredura própria), showcase/decorativos, axe/visual no CI.

## Lote idioma (sobre 5131ab86)
- Varredura texto visível/aria-label/placeholder em ui/ (documento já é lang=pt-BR): selos padrão do VisualState (consumidores reais CommandCenterHeader/WorkspaceReadySection) eram inglês — Live/Syncing/Processing/Recommended/Action Required/Blocked/Planned/No Data → Ao vivo/Sincronizando/Processando/Recomendado/Ação necessária/Bloqueado/Planejado/Sem dados (Beta é igual; rótulo customizado preservado). Demais aria-labels/placeholders em uso real já pt-BR.
- Restante: CommandPalette aria-label "Command palette" (reconciliar com lote combobox d29eec1c na publicação), StyleShowcase/sign-in-page em inglês sem consumidor real, jargão intencional (AIDA Hook, ICP, Pipeline), idioma de feature fora de ui/ (varredura própria), axe/visual no CI.

## Lote zoom-reflow (sobre 71d3f601)
- Varredura larguras fixas/overflow/truncate em ui/ (reflow 320px, zoom 200%): legenda do ChannelDonut tinha min-w-[220px] fixo (estoura contêiner estreito com padding) → min-w-[min(220px,100%)]; grade do FunnelBars era 140px fixos → minmax(0,140px)/minmax(0,1fr); rótulos truncados sem acesso ao texto completo (ChannelDonut, FunnelBars, LiveStatsWidget) ganham title + min-w-0 onde faltava. ModuleAgentWidget já tinha max-w-[calc(100vw-2rem)]; Pagination já flex-wrap.
- Restante: CommandPalette truncate sem title (reconciliar com lote combobox d29eec1c na publicação), AIContextPopover w-72/truncate sem consumidores, DropdownMenu w-48 absoluto (cabe em 320px), reflow de feature fora de ui/ (varredura própria), showcase/decorativos, axe/visual no CI.

## Lote espacamento-texto (sobre ed048b4a)
- WCAG 1.4.12 (line-height 1,5 / letter-spacing 0,12em / word-spacing 0,16em sem perda): primitivos com texto em uso real tinham altura fixa — Button (89 importadores) h-8/9/10/11 + whitespace-nowrap (rótulo mais largo vazava do fundo, linha mais alta cortava), Input (15) e Select (8) h-8/9/10/11. Agora min-h-* nos tamanhos com texto (visual idêntico sem espaçamento extra; cresce com ele) e Button sem nowrap (rótulo quebra linha, text-center). Tamanhos icon seguem h-* (sem texto). AuroraButton já era min-h.
- Restante: Fab h-12 com label sem consumidor real (corrigir se ganhar), v2/Button e v2/Input e CyberInput sem consumidores, leading-none em títulos (Alert/KpiCard/ModuleAgentWidget — contêiner cresce, sem corte; reavaliar com axe/visual), line-clamp DealsGrid/BentoInsight (truncamento é desenho do cartão, título completo no destino), espaçamento de feature fora de ui/ e showcase/decorativos (varredura própria), axe/visual no CI.

## Lote foco-visivel-2 (sobre 6a15cf09)
- Restante foco visível: todo outline-none em ui/ já tinha anel substituto e globals.css tem baseline :focus-visible 2px --focus-ring. Lacuna era a COR do anel: BlockedState/CopyButton/BugReportButton usavam ring-brand (ciano cru #00D4FF, ~1,9:1 sobre superfície clara — reprova não-texto 3:1) em vez do token --focus-ring (brand-text escurecido no claro, brand no escuro) → ring-focus-ring. Card interativo (role=button, 92 importadores do primitivo) e abas Missões/Conquistas do GamificationWidget dependiam só do baseline global → anel explícito padrão (ring-2 focus-ring + offset).
- Restante: BottomSheet/CalendarHeatmap ring-brand sem consumidor real (dedup/registrado), BrandOrb/ThemeSwitcher só baseline global (ThemeSwitcher sem consumidor; BrandOrb canvas — anel quadrado do outline global, reavaliar com aceite visual), CommandPalette input ring-0 com foco indicado pelo contêiner (reconciliar com lote combobox d29eec1c), foco de feature fora de ui/ e showcase/decorativos (varredura própria), axe/visual no CI.

## Lote ordem-leitura (sobre 3a4ce65f)
- Varredura ordem visual × DOM em ui/ (flex-reverse/order/float/grid placement/columns): DialogFooter e DrawerFooter usavam flex-col-reverse no mobile — visual invertia as ações (Confirmar em cima) mas leitura/tab seguiam o DOM (Cancelar primeiro), divergência WCAG 1.3.2/2.4.3. Agora flex-col gap-2 (visual = DOM no mobile; desktop sm:flex-row justify-end idêntico, gap substitui space-x). Mudança visual só no mobile: ordem das ações passa a ser a do DOM.
- Conferidos sem correção: DataTable flex-row-reverse em cabeçalho à direita (só inverte rótulo × ícone decorativo aria-hidden, nome acessível íntegro), ModuleAgentWidget flex-col-reverse (disclosure: gatilho primeiro no DOM/tab, painel abre acima por ser fixo no rodapé — padrão intencional), nenhum order-*/float/grid-area/columns em ui/.
- Restante: v2/Dialog col-reverse sem consumidores, ordem de leitura de feature fora de ui/ e showcase/decorativos (varredura própria), aceite visual mobile dos rodapés, axe/visual no CI.

## Lote contraste-nao-texto (sobre bb62d420)
- WCAG 1.4.11 (limite de controle/ícone informativo >= 3:1): o token --border-input já existia p/ isso (globals.css A03-P1-09, calculado 3,49:1 claro / 3,16:1 escuro contra --surface), mas Input (15 importadores), Select (8) e Textarea (6) usavam border-line decorativa (1,28:1 claro / 1,44:1 escuro) nas variantes default/cosmic/vancouver/holographic, e os controles da Pagination (seletor de tamanho e salto de página) idem. Agora border-input (hover/foco seguem line-strong 5,75:1/4,67:1). Mudança visual: borda dos campos mais forte, é o desenho do token.
- Restante: variantes filled/ghost border-transparent (identificação só pelo preenchimento surface-2 — decisão de design), campos crus border-line do AIEmailGenerator/BugReportButton (sem consumidor real do BugReport; AIEmail em uso, lote próprio), Button outline/ghost border-line, indicadores bg-brand/brand-2 sobre claro (ponto de presença, barras — texto/estado já têm alternativa textual dos lotes anteriores), contraste não-textual de feature fora de ui/ e showcase/decorativos (varredura própria), aceite visual da borda mais forte, axe/visual no CI.

## Lote gesto-arrastar (sobre e9349757) — tema esgotado em uso real, lote de verificação
- WCAG 2.5.7 (alternativa de clique p/ arrastar/gesto) + hover-only em ui/: único drag em uso real é o swipe horizontal do Toaster, que já tem botão "Fechar notificação" (clique simples) e timeout; dicas hover dos botões flutuantes (CopilotTrigger, VoiceCommandWidget, BugReportButton) já abrem em group-focus-visible/focus-within, são aria-hidden e o nome acessível está no aria-label do botão; nenhum onDoubleClick/onContextMenu/long-press/slider em ui/; tilt/magnetic/spotlight são decorativos sem ação. Sem correção de código a fazer — lote registra a varredura e adiciona teste-guarda (dispensa do toast pelo botão; dicas em foco) p/ não regredir.
- Restante: BottomSheet (vaul) sem consumidor real e sem botão fechar próprio (arrastar/overlay/Esc — corrigir se ganhar consumidor, junto do ring-brand registrado), Carousel embla sem consumidor real (botões/dots já são a alternativa ao swipe), dica do CopilotTrigger recortada por overflow-hidden (decisão de design, já registrada), gesto/hover de feature fora de ui/ (CrmBoard drag-and-drop etc. — varredura própria), showcase/decorativos, axe/visual no CI.

## Lote consistencia (sobre 0d498430)
- WCAG 3.2.4 (mesmo conceito, mesmo nome/ícone) em ui/: nomes de fechar já seguem o padrão "Fechar <coisa>" e sucesso/info já eram CheckCircle2/Info em tudo. Inconsistência real era o par erro/aviso invertido: Alert usa erro=AlertCircle e aviso=AlertTriangle, mas o Toaster mostrava erro com AlertTriangle (ícone de aviso) e a Timeline mostrava alerta âmbar com AlertCircle (ícone de erro). Agora o mapa é único em Alert/Toaster/Timeline/AIEmailGenerator/ModuleAgentWidget (erro=AlertCircle) e LiveStatsWidget/VisualState (aviso=AlertTriangle). Mudança visual: ícone do toast de erro e do alerta da Timeline trocam de forma.
- Restante: "Copiar"/"Copiado!" (CopyButton) × "Copiar Texto" (AIEmailGenerator) — mesmo conceito, rótulo mais específico no contexto, decisão de conteúdo; CommandPalette aria-label "Command palette" (reconciliar com lote combobox d29eec1c), Modal "Fechar diálogo" × Dialog "Fechar modal" (Modal sem consumidores, dedup registrado), consistência de feature fora de ui/ e showcase/decorativos (varredura própria), aceite visual dos ícones trocados, axe/visual no CI.

## Lote bordas-cruas (sobre ace37035)
- Restante do contraste-nao-texto: campos crus editáveis do AIEmailGenerator (assunto/corpo/mensagem, em uso no LeadDetailDrawer) usavam border-line decorativa → border-input; Button outline (fundo transparente, identificação depende da borda) idem. Ghost segue border-transparent por desenho (texto + hover identificam; borda mudaria a variante). Painéis de leitura (script/objeções) seguem border-line decorativa.
- Restante: BugReportButton campos crus sem consumidor real, secondary/tertiary/vancouver com preenchimento surface (identificação não depende só da borda), variantes filled/ghost dos primitivos (decisão de design já registrada), contraste de feature fora de ui/, showcase, aceite visual da borda mais forte, axe/visual no CI.

## Lote entrada-redundante (sobre 9a9601c1)
- WCAG 3.3.7 (reentrada redundante) + 3.3.8 (autenticação acessível) em ui/: nenhum onPaste bloqueando colar, nenhum captcha cognitivo, nenhum campo de confirmação repetida (senha/e-mail) em uso real. Lacuna: primitivo sign-in-page (demo, sem consumidor roteado — login real é feature) sem autoComplete, gerenciador de senhas não reconhecia os campos → autoComplete=email/current-password (colar e gerenciador liberados, 3.3.8). Teste-guarda: colar em Input/Textarea primitivos não é prevenido.
- Restante: autenticação real (LoginScreen/2FA) é feature fora de ui/ — varredura própria (autoComplete, colar código, alternativa a teste cognitivo); reentrada em formulários de feature idem; showcase, axe/visual no CI.

## Lote tempo-limite (sobre ba471305)
- WCAG 2.2.1/2.2.2 em ui/: Toaster auto-dismiss 4,5s sem pausa — quem lê devagar (ou navega por teclado até o botão fechar) perdia a mensagem, inclusive erro. Agora o timer pausa com ponteiro sobre o toast ou foco dentro dele e retoma ao sair/desfocar. LiveStatsWidget refresh 60s rodava com aba oculta → pula quando document.hidden (anúncio já era só na primeira carga). Conferidos: CopyButton/AIEmailGenerator "copiado" 2s (estado transitório, texto permanente no botão), CommandPalette debounce (não é limite p/ o usuário), ClockCalendarWidget 1s sem consumidor, AiReasoningVisualizer/BrandOrb/ClickSpark/Gamified3DOrb decorativos.
- Restante: pausa explícita do refresh LiveStats (botão) é decisão de produto; sessão/timeout de autenticação é feature; tempo-limite de feature fora de ui/, showcase, axe/visual no CI.

## Lote sensorial (sobre bcc178ee)
- WCAG 1.3.3 (características sensoriais) em ui/: nenhuma instrução textual só por cor/forma/posição ("clique no botão verde" etc.) e SoundFX é sempre reforço (estado também é texto/aria). Lacunas fechadas: tendência do KpiCard (consumidores reais em dashboards) era só sinal +/- e cor → sr-only "alta de"/"baixa de" (mesmo padrão do DeltaPill); Checklist mostrava o ícone Check nos dois estados, distinguindo concluído/pendente só pela cor → check só no concluído e sr-only "(pendente)" simétrico ao "(concluído)". Mudança visual: item pendente do Checklist fica com a caixa vazia.
- Restante: FindingsList tone win/gap só cor de borda/chip + ícone do chamador, sem consumidor real (sr-only "ponto forte/lacuna" se ganhar); KpiCard active sem onSelect já registrado no status-cor; sensorial de feature fora de ui/, showcase, aceite visual da caixa vazia, axe/visual no CI.

## Lote mudanca-contexto (sobre 3888af28)
- WCAG 3.2.1/3.2.2 em ui/: nenhum onFocus abrindo/navegando (só som decorativo e pausa do toast), CommandPalette navega só em Enter/clique explícito. Lacunas na Pagination (uso real): salto de página submetia no blur — digitar e tabular p/ fora mudava a página sem aviso (a dica só falava do Enter) → submit só no Enter/envio explícito; seletor de tamanho recarrega a lista no onChange sem avisar → hint sr-only ligada "A lista atualiza ao escolher." (aviso prévio, exceção do 3.2.2). Mudança de comportamento: clicar fora do campo de salto não pula mais de página.
- Restante: selects de feature que filtram/navegam no onChange fora de ui/ (varredura própria), showcase, aceite do novo comportamento do salto, axe/visual no CI.

## Lote sugestao-erro (sobre 84da029e)
- WCAG 3.3.1/3.3.3 em ui/ sem duplicar form-erros (errorMessage dos primitivos): salto de página da Pagination corrigia em silêncio — fora da faixa era clampado p/ 1/total e inválido resetava p/ página atual, sem identificar o erro nem sugerir correção. Agora mantém o valor digitado, marca aria-invalid + borda danger e mostra role=alert visível "Página inválida. Informe um número entre 1 e N." ligado via aria-describedby (somado à dica); digitar limpa o erro. Conferidos: AIEmailGenerator/ModuleAgentWidget erro já é role=alert com texto (sugestão de retry no ModuleAgent; cores rose/red cruas são do lote contraste), BugReportButton required nativo identifica o campo (whitespace-only passa no required e o submit retorna em silêncio — sem consumidor real, corrigir se ganhar).
- Restante: erro genérico de feature fora de ui/ (toast sem campo/sugestão — varredura própria), showcase, aceite visual da mensagem de erro sob o salto, axe/visual no CI.

## Lote prevencao-erro (sobre a88c8d22)
- WCAG 3.3.4/3.3.6 (prevenção de erro) em ui/: ConfirmDialog já cobre exclusões de feature (~14 call sites, foco no Cancelar). Lacuna em uso real: "Regerar com Novo Tom" do AIEmailGenerator (LeadDetailDrawer) sobrescrevia o resultado editável (assunto/corpo/mensagem) sem confirmação nem desfazer — edição da pessoa perdida num clique. Agora, se houve edição desde a geração, regerar pede confirmação danger ("Descartar suas edições?", foco no Cancelar); sem edição, regera direto sem fricção. Conferidos: VoiceCommandWidget "Limpar" apaga transcrição refeita falando de novo (baixo custo, sem confirmação por desenho), ContextualTip/Alert dispensar é reversível na próxima visita, ModuleAgentWidget sem limpar conversa.
- Restante: ações destrutivas de feature fora de ui/ sem ConfirmDialog (varredura própria), desfazer (undo) em toast é decisão de produto, showcase, aceite do diálogo, axe/visual no CI.

## Lote ajuda-consistente (sobre 8d483899)
- WCAG 3.2.6 (ajuda consistente) em ui/: mecanismos de ajuda flutuantes (VoiceCommandWidget no MainLayout, dock de assistentes) têm posição/nome estáveis entre módulos. Lacuna: fallback padrão do ErrorBoundary dizia "recarregue a página ou contate o suporte" sem oferecer nenhuma ação — ajuda prometida e não acionável, beco sem saída p/ quem não sabe recarregar pelo navegador. Agora botão "Recarregar a página" no próprio fallback (sem inventar endereço de suporte). Conferidos: BugReportButton "Reportar um problema" consistente mas sem consumidor montado (registrado), ContextualTip dica dispensável no fluxo, hint dos primitivos sempre abaixo do campo.
- Restante: montar BugReportButton como ajuda global é decisão de produto/layout; canal de suporte real (endereço/rota) idem; ajuda de feature fora de ui/ (GlobalHelpCenter voice-hub — posição/nome conferir em varredura própria), showcase, axe/visual no CI.

## Lote rotulo-nome (sobre d3051de4)
- WCAG 2.5.3 (rótulo no nome) em ui/: toggle do GamificationWidget mostra "Missões & Badges" mas o aria-label era "Abrir/Fechar missões e conquistas" — não continha o rótulo visível (controle por voz "clicar Missões & Badges" falhava) → "Missões & Badges (abrir/fechar)", rótulo no início. Cabeçalho ordenável do DataTable era "Ordenar por <coluna>" (continha, mas não no início) → "<coluna> (ordenar[, atualmente crescente/decrescente])". Conferidos conformes: Enviar/Enviar e-mail, Tentar/Tentar novamente, Copiar (label prop), Anterior/Próxima sem aria-label divergente, demais aria-labels são de controles só-ícone (sem rótulo visível).
- Restante: Toggle/CopyButton com ariaLabel customizado do chamador pode divergir (responsabilidade do chamador, documentar na API se virar lote), CommandPalette "Command palette" (reconciliar com combobox d29eec1c), rótulo-no-nome de feature fora de ui/, showcase, axe/visual no CI.

## Lote navegacao-consistente (sobre 1d10a47c) — tema esgotado em uso real, lote de verificação
- WCAG 3.2.3 (navegação repetida na mesma ordem relativa) em ui/: Pagination é o mecanismo repetido em uso real (empresas, contatos, matrizes do playbook) e a ordem dos controles é fixa no primitivo — info, tamanho, salto, primeira, anterior, próxima, última; presença condicional (salto >3 páginas, primeira/última >2, tamanho opcional) não altera a ordem relativa dos presentes. FloatingNavbar repete a mesma sequência de links no desktop e no menu móvel; TabNavCards segue a ordem dos itens. Nenhum dos dois tem consumidor real hoje (só testes/export). Sem correção de código a fazer — lote registra a varredura e adiciona teste-guarda das três ordens p/ não regredir.
- Restante: posição relativa links × tema/CTA muda entre desktop e móvel no FloatingNavbar (padrão hambúrguer responsivo; reavaliar se ganhar consumidor na landing), ordem de navegação de feature fora de ui/ (sidebar/menus do MainLayout — varredura própria), showcase, axe/visual no CI.

## Lote atalhos-tecla (sobre 121034dd) — tema esgotado em uso real, lote de verificação
- WCAG 2.1.4 (atalho de tecla de caractere única) em ui/: nenhum atalho de letra/pontuação/número solto. Único atalho global é Ctrl/Cmd+K da CommandPalette (modificado, fora do critério) + Escape p/ fechar; ModuleAgentWidget/Modal/ToolTechPopover só Escape; DropdownMenu/TabNavCards/Carousel setas/Home/End no componente focado; Card/VirtualTable Enter/Espaço no elemento focado (ativação padrão); nenhum accessKey em src/. Sem correção de código a fazer — lote registra a varredura e adiciona teste-guarda ('k' e Shift+K não abrem a paleta; Ctrl+K abre).
- Restante: atalhos de feature fora de ui/ (varredura própria — ex.: copiloto Ctrl+K escopado já registrado), showcase, axe/visual no CI.

## Lote ponteiro-cancelar (sobre b41ed61b)
- WCAG 2.5.2 (cancelamento de ponteiro) em ui/: nenhum onPointerDown/onMouseDown/onTouchStart executando ação; Toaster dispensa só no dragEnd acima do limiar (soltar antes cancela). Lacuna real: Dialog/Drawer (conveniência, consumidores reais incl. ConfirmDialog) — o Radix modal defere o fechamento ao pressionar fora p/ o click, mas o click dispara no ancestral comum mesmo soltando dentro do diálogo, então arrastar de volta não cancelava. Novo hook pointerCancelOutside rastreia down/up e veta o fechamento quando o up foi dentro; clique completo fora fecha como antes, botão direito fora não fecha mais. Mudança de comportamento só no arrastar-p/-dentro.
- Restante: composição primitiva DialogContent/DrawerContent sem o hook (sem consumidor fora de ui/ hoje; aplicar se ganhar), BottomSheet/Modal sem consumidor real (Modal fecha no click do overlay, já cancelável), ponteiro de feature fora de ui/, showcase, aceite do comportamento, axe/visual no CI.

## Lote foco-nao-obscurecido (sobre c9e71ebd)
- WCAG 2.4.11 (foco não obscurecido) em ui/: widgets fixos no rodapé em uso real (VoiceCommandWidget bottom-4 right-16, CopilotTrigger/AssistantsDock bottom-4 right-4, ModuleAgentWidget bottom-4 left-4; botões 44–48px, dock empilha em coluna) cobriam o elemento focado ao tabular até o fim do conteúdo do <main> rolável — nenhum scroll-padding/scroll-margin existia fora da landing. Agora globals.css reserva scroll-padding-bottom: 7.5rem em html e main (offset 1rem + dock empilhado), p/ o navegador rolar o foco p/ cima dos widgets. Topbar sticky fica fora do <main> (coluna flex), sem obscurecer o topo da rolagem.
- Restante: Toaster fixo bottom-6 right-6 transitório (pointer-events-none, some em 4,5s — foco sob toast é temporário por desenho), painéis abertos dos widgets (ModuleAgentWidget/AssistantsDock expandidos cobrem conteúdo por decisão do usuário ao abrir), foco obscurecido de feature fora de ui/ (headers sticky internos de página — varredura própria), showcase, aceite visual/teclado, axe/visual no CI.

## Lote alvo-arrastar (sobre c52eafa4)
- WCAG 2.5.8 (alvo mínimo 24×24) restante em ui/ sem duplicar alvos-toque: "Limpar" do VoiceCommandWidget (montado no MainLayout) era texto de 10px sem padding (~14px de altura) → min-h-6 com px-2 e anel de foco; "Tentar" do erro do ModuleAgentWidget ~23px → min-h-6; abas Missões/Conquistas do GamificationWidget no limite exato (py-1 + text-xs = 24px) → min-h-6 garantido. Conferidos ≥24: fechar de Toaster/Alert/Dialog/Drawer (32px), Pagination (select/salto ~26px), Toggle sm (24px), AIEmailGenerator py-1.5, links inline em texto (exceção do critério).
- Restante: OperationalStateContainer botão py-1 text-[11px] (~23px, território da Ema e589e043 — corrigir na reconciliação), alvos de feature fora de ui/, showcase, aceite visual, axe/visual no CI.

## Lote midia-texto (sobre 2f570f41)
- WCAG 1.2.x (mídia com alternativa textual) em ui/: nenhum <audio>/<video>/autoplay nos primitivos; SoundFX é sempre reforço de estado visual/aria (lote sensorial). VoiceCommandWidget (MainLayout) já mostra transcrição e resultado em texto, mas o resultado não era anunciado (foco fica no botão do microfone, painel surge sem live region) → role=status no resultado; visualizador de onda decorativo → aria-hidden; rec.onerror (microfone negado/sem áudio) era silencioso → toast.error textual, mesmo canal do navegador sem suporte. Transcrição interim segue sem live region de propósito (atualiza a cada sílaba, anunciaria ruído; o resultado final é o anúncio).
- Restante: gravações/playback e legendas de feature fora de ui/ (voice-hub, chamadas — varredura própria c/ Lena/Aurora), showcase, axe/visual no CI.

## Lote bugreport-validacao (sobre 3494b66f)
- Restante do lote sugestao-erro: BugReportButton whitespace-only passava no `required` nativo e o submit retornava em silêncio (WCAG 3.3.1). Agora form `noValidate` + validação própria: erro por campo com role=alert visível ("Informe um título para o relato." / "Descreva o que aconteceu."), aria-invalid + aria-describedby somado, borda danger, foco no primeiro campo inválido; digitar limpa o erro do campo. Primitivo de ajuda sem consumidor montado — corrigido mesmo assim p/ nascer certo quando montar (decisão de montar segue produto/layout).
- Restante: montar BugReportButton como ajuda global (produto/layout), asterisco visível de obrigatório (design), feature fora de ui/, showcase, axe/visual no CI.

## Lote copiar-consistente (sobre e4886a28)
- Restante do lote consistencia (WCAG 3.2.4): "Copiar"/"Copiado!" (CopyButton, com live region + alerta de falha) × "Copiar Texto" (AIEmailGenerator, só troca de texto do botão e promessa de clipboard rejeitada em silêncio). Unificado sem mudar layout: rótulo "Copiar texto" (sentence case do padrão), sucesso "Copiado!" anunciado em role=status persistente, falha "Não foi possível copiar" em role=alert — mesmo texto/canal do CopyButton; ícones aria-hidden.
- Restante: Toggle/CopyButton ariaLabel customizado do chamador (responsabilidade do chamador), copiar de feature fora de ui/, showcase, axe/visual no CI.

## Lote dedup-modal (sobre 7c669a12) — deprecação preparada, sem remoção
- Dedup registrado: Modal sem consumidor real (só 2 testes) e BottomSheet sem nenhum consumidor; nenhum dos dois está no barrel ui/index.ts (Dialog/Drawer estão). Preparada deprecação segura: `@deprecated` nos dois apontando p/ Dialog/Drawer + nota de migração/inventário/roteiro de remoção em docs/design-system/dedup-modal-bottomsheet.md (incl. conferir vaul órfão na remoção). Nada removido — export direto segue funcionando.
- Restante: remoção em lote próprio após confirmar zero imports na main viva pós-rebase (apagar arquivos + testes do Modal, suíte/CI); bottom sheet deslizável como requisito de produto reabre o BottomSheet com as lacunas registradas (fechar próprio, ring-brand); showcase, axe/visual no CI.
