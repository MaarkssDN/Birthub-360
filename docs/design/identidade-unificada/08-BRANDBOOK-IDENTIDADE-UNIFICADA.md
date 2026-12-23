# 08 — BRANDBOOK DA IDENTIDADE VISUAL UNIFICADA (Birth Hub 360°)

**Missão ONDA-006-T05 · Agente 39-Tina (Marca, Ativos e Documentação de Produto)** · 2026-11-28
Worktree: `D:\Github\Birthub-360-worktrees\identidade-unificada\wt-01` · branch `integracao/identidade-unificada`

> **Regra de leitura (obrigatória):** este documento descreve o que está
> **EFETIVAMENTE IMPLEMENTADO** na worktree, com evidência de arquivo, e o que
> permanece **PROPOSTO / PENDENTE DE HOMOLOGAÇÃO**. A operação está em
> **NO-GO** até o parecer do Agente 09/Silas (doc 05) — nada aqui é
> homologado para release. Onde a documentação de planejamento (docs 00–06,
> produzida na frente de governança e presente no repositório principal,
> branch `feat/squad-100-criacao-20261125`) divergir desta implementação,
> **vale a implementação** até deliberação contrária.

Legenda de status usada em todo o documento:
- **[IMPLEMENTADO]** — existe em código/arquivo nesta worktree (evidência citada).
- **[PROPOSTO]** — decisão ou especificação ainda não materializada em código.
- **[PENDENTE DE HOMOLOGAÇÃO]** — implementado, aguardando aceite humano/Silas.

---

## 1. Identidade e posicionamento

| Item | Conteúdo | Status |
|---|---|---|
| Nome de marca | **Birth Hub 360°** (grafia dominante em artefatos voltados ao usuário; `birthhub360` em identificadores) | [PROPOSTO] — grafia `°`×`º` e `Birthub`×`Birth Hub` pendente (ver brandbook Genesis, conflito C-14) |
| Categoria | "Sistema Operacional de Revenue Intelligence" — não é CRM convencional | [PROPOSTO] — decisão do usuário 2026-11-13 (`v2/FONTE-DE-VERDADE.md §2`, documentada em `identidade-visual/brand-system/01-MARCA/brandbook.md`) |
| Promessa funcional | Dados em movimento, IA ativa, velocidade/foco, resiliência/observabilidade | [PROPOSTO] — derivado de `PRODUCT.md` |
| Público | SDRs/BDRs/Closers e liderança | [PROPOSTO] |
| Missão/visão/valores/slogan | Não verificados em fonte aprovada | [NÃO VERIFICADO] — não criar até aprovação humana |
| Linguagem visual | "Neon Editorial Cinematic": composição editorial, profundidade, glow; **proibida fotografia humana genérica**; texto nunca branco/preto puro | [PROPOSTO] provisória (candidato N1 é referência criativa, não regra) |

Detalhamento de marca (essência, personalidade, identidade verbal, proteção
de logo, usos incorretos): `identidade-visual/brand-system/01-MARCA/brandbook.md` e
`identidade-visual/brand-system/02-IDENTIDADE-VISUAL/*` (repositório principal). Este
documento **não duplica** esses manuais — consolida a camada visual que a
implementação efetivamente aplica.

---

## 2. Paleta oficial — Neon imutável (L1)

Fonte canônica: `identidade-visual/birthhub360/tokens/birthhub360.css`
(importada por `src/styles/official-identity.css`). **A paleta Neon é
IMUTÁVEL** — decisão registrada; nenhuma etapa da onda a altera.

### 2.1 Cores de marca (heading)

| Token | Hex | Papel |
|---|---|---|
| `--color-heading-cyan` | `#00D4FF` | Primária — marca/CTA/interativo (`--brand`, `--color-interactive-primary`) |
| `--color-heading-pink` | `#FF2D9B` | Secundária (`--brand-2`) |
| `--color-heading-gold` | `#FFC107` | Acento/KPI (`--gold`, `--warn`) |
| `--color-heading-iris` | `#8B7DFF` | Iris — títulos de seção, acento de ícones |
| `--color-heading-blue` | `#3B82F6` | Info (`--info`) |
| `--color-heading-success` | `#22C55E` | Sucesso (`--ok`) |
| `--color-heading-danger` | `#EF4444` | Perigo/crítico |

### 2.2 Superfícies e neutros

| Token | Hex | Papel |
|---|---|---|
| `--color-background` / `--palette-neon-black` | `#0D0D0D` | Fundo — nunca texto |
| `--color-surface` / `--palette-neon-card` | `#14141A` | Superfície base |
| `--color-surface-elevated` | `#1C1C24` | Superfície elevada |
| `--color-surface-hover` | `#252532` | Hover |
| `--color-text-primary` / `--palette-neon-white` | `#F8F9FF` | Texto primário (nunca branco puro `#FFF`) |
| `--color-text-secondary` | `#9EADC8` | Texto secundário |
| `--color-text-muted` | `#A1A1B5` | Metadados |

### 2.3 Gradientes oficiais (L1)

| Token | Definição | Uso |
|---|---|---|
| `--grad-brand` | `linear-gradient(135deg, #00D4FF→#FF2D9B→#FFC107)` | Marca — títulos hero, destaques |
| `--grad-cta` | `linear-gradient(135deg, #FF2D9B→#00D4FF)` | Botões/CTAs |
| `--grad-orbit` | `conic-gradient` cônico 360° (`OrbitRing`, `BirthHubOrbit360`) | Elemento orbital da marca |
| `--grad-cyan-pink`, `--grad-gold`, `--grad-vancouver` | variantes | conforme token |

### 2.4 Escala Neon translúcido (L4) — [IMPLEMENTADO]

Definida em `src/styles/aurora-glass.css` §"L4 · Escala de Neon
translúcido" (linhas ~505–525). Quatro famílias × quatro intensidades:

- `--neon-{cyan|pink|gold|iris}-100` = cor canônica pura → **somente
  fills/bordas, nunca texto corrido**.
- `--neon-{fam}-200/300/400` = `color-mix` com `--ink`/`--ink-2`
  (65%/45%/30%) para hierarquia de texto e estados.

**Regra de uso (implementada):** texto corrido NUNCA recebe neon;
neon-text apenas em display, headings, KPIs e estados ativos. Verificável
pelo gate `npm run verify:design-tokens`
(`scripts/verify-design-tokens.mjs` + baseline congelada de 178 arquivos /
3.191 hex legados — ratchet, só pode diminuir).

---

## 3. Tipografia semântica (L3)

### 3.1 Famílias — [IMPLEMENTADO]

Definidas em `identidade-visual/birthhub360/tokens/birthhub360.css`
(linhas 18–27) e auto-hospedadas em `src/styles/globals.css`:

| Token | Família | Papel |
|---|---|---|
| `--font-display` / `--font-heading` | **Sora** | Títulos, heroes, ações, display |
| `--font-interface` / `--font-body` | **Inter** (`font-feature-settings: "cv05","cv11","ss01"`) | Interface, menus, formulários, tabelas, corpo |
| `--font-mono` / `--font-data` / `--font-kpi` / `--font-code` | **IBM Plex Mono** | Dados, código, KPIs, métricas, badges técnicos |

### 3.2 Papéis tipográficos — [IMPLEMENTADO]

Tokens `--type-*` (`aurora-glass.css` ~L495–503) + utilities `.type-*`
(~L568–630). Cor por papel; família/tamanho nas utilities:

| Utility | Token de cor | Família | Uso |
|---|---|---|---|
| `.type-display` | `--type-display` (cyan) | Sora 1.75rem/700 | Títulos de página (ou `.aurora-title` gradiente) |
| `.type-heading` | `--type-heading` (iris) | Sora 1.125rem/600 | Títulos de card/seção |
| `.type-subtitle` | `--type-subtitle` (`--ink-2`) | Inter 0.95rem | Subtítulos — nunca branco |
| `.type-body` | `--type-body` (`--ink-2`) | Inter 0.875rem | Texto corrido |
| `.type-kpi` | `--type-kpi` (gold) | Plex Mono 1.5rem, `tabular-nums` | Indicadores numéricos |
| `.type-meta` | `--type-meta` (`--ink-2`) | Plex Mono 0.72rem uppercase | Metadados/labels |
| `.type-link` | `--type-link` (`--brand-text`) | herdada | Links interativos |
| `.type-active` | `--type-active` (cyan) | herdada, 600 | Estados ativos/selecionados |
| `.type-code` | `--type-code` (`--ink-2`) | Plex Mono 0.85em | Código/dados técnicos |

**Regra:** texto corrido nunca é branco puro — usa `--ink-2`
(`--color-text-secondary`/`--color-text-muted`).

---

## 4. Superfícies, vidro e profundidade (L4/L5)

### 4.1 Vidro — [IMPLEMENTADO]

Tokens em `aurora-glass.css` (topo do arquivo e §L3/L4):
`--glass-blur: 22px`, `--glass-blur-strong: 32px`,
`--glass-tint{,-strong,-subtle}` (color-mix de `--surface`),
`--glass-border{,-strong}`, `--glass-highlight` (inset de luz).
Classes: `.aurora-glass`, `.aurora-glass-strong`, `.aurora-glass-subtle`,
`.aurora-glass-pop`.

**Fallback obrigatório [IMPLEMENTADO]:** `@supports not
(backdrop-filter)` e `html[data-perf="low"]` degradam para
`background: var(--surface)` sem blur — o vidro nunca pode prejudicar
legibilidade/performance (`aurora-glass.css` ~L632–667).

### 4.2 Taxonomia de superfícies — [IMPLEMENTADO]

Cinco níveis (conforme doc 02 §L5), mapeados a classes reais:

| Nível | Classes/tokens | Uso |
|---|---|---|
| Canvas | `.bh-app-canvas` (~L333) | Fundo da área autenticada |
| Navegação | `.bh-module-rail`, `.bh-module-panel`, `.bh-topbar` (~L276–296) | Shell: rail de módulos, painel, topbar |
| Conteúdo | `.bh-platform-card` (~L252), `.aurora-glass` | Cards e painéis de conteúdo |
| Flutuante | `.aurora-glass-pop`, `.aurora-scrim` (~L417–437) | Popovers, drawers, modais, scrims |
| Destaque | `.aurora-halo-{cyan,pink,gold,iris}` (~L90–93), `.aurora-kpi`, `.aurora-kicker`, `.aurora-title` | KPIs, títulos hero, halos de marca |

Scrims por profundidade: `--scrim-subtle/default/strong`
(~L544–547) sobre `--lux-obsidian`.

### 4.3 Profundidade — [IMPLEMENTADO]

`--depth-1` a `--depth-4` (light ~L21–24, dark ~L48–51): sombras frias em
camadas — "profundidade por luz, não por borda".

### 4.4 Foco e utilitários de estado — [IMPLEMENTADO]

`--focus-halo` (~L550); `.aurora-icon-well` (~L297); `.aurora-kpi`,
`.aurora-skeleton`, `.aurora-row-hover`, `.bh-interactive`.

---

## 5. Iconografia — Icon3D CSS puro

Decisão: **Icon3D em CSS puro** (sem biblioteca de ícones 3D, sem assets
binários novos). [IMPLEMENTADO]

- **Poço de vidro:** `.icon-3d` (~L102–132) — wrapper com `--glass-tint`,
  borda hairline e sombra interna; o glyph (SVG) "flutua" dentro.
- **Escala:** `--icon-3d-size-{sm,md,lg,xl}` = 34/44/56/72px;
  `--icon-3d-glyph-{sm..xl}` = 16/20/26/34px;
  `--icon-3d-radius-{sm..xl}` = 10/13/16/20px; base 14px (~L529–541).
  Classes `.icon-3d-sm/-md/-lg/-xl` (~L134–141).
- **Acentos:** `--icon-3d-accent` default `var(--brand)`; variantes
  `.icon-3d-{cyan,pink,gold,iris,ok,warn}` (~L144–149).
- **Estados:** `.icon-3d-active` (~L152), hover/focus com lift + glow
  (~L177–194), respeitando `prefers-reduced-motion` e `data-perf="low"`.
- **Layout:** `src/components/layout/**` migrado para a taxonomia
  (relatório ONDA-006-T03); state ativo do poço reimplementado em
  `src/components/layout/Sidebar.css` consumindo `--icon-3d-accent`.

Ícones de interface: lucide-react nos módulos + `PillarIcons`/`BrandIcons`
(24×24, traço arredondado) — ver `identidade-visual/brand-system/01-MARCA/brandbook.md` §14.
Personagens: 29 SVGs em `identidade-visual/birthhub360/characters/`
(contagem de agentes diverge entre fontes — decisão pendente do Agente 00).

---

## 6. Motion System unificado (L6)

Fonte canônica CSS: `src/styles/aurora-glass.css` §"L6 · MOTION SYSTEM
UNIFICADO" (~L677–715). Fonte canônica JS: `src/lib/motion.ts`.
`src/lib/motion-v2.ts` **removido** (fusão D-02, ONDA-006-T04);
`src/lib/motion-v2.css` migrado para tokens canônicos (arquivo CSS não
importado por entrypoint — débito técnico registrado, não bloqueante).

### 6.1 Dois níveis de movimento — [IMPLEMENTADO]

| Nível | Durações | Easing | Contexto |
|---|---|---|---|
| **Operacional** (app autenticado) | `--dur-instant/fast/base/slow/slowest` = 100/160/240/360/500ms — **teto 360ms para tarefas** | `--ease-operational` = `--ease-out-expo` | Animação nunca atrasa tarefa |
| **Comercial** (landing/auth/onboarding — superfícies Persuade) | até `--dur-cinematic` = 1200ms | `--ease-cinematic` | Uso excepcional |

Easings canônicos: `--ease-standard` (0.4,0,0.2,1), `--ease-enter`
(0.22,1,0.36,1), `--ease-exit` (0.4,0,1,1), `--ease-out-expo`
(0.16,1,0.3,1), `--ease-spring-soft` (0.34,1.4,0.64,1).
Aliases de compatibilidade: `--duration-*` e `--ease-emphasized` apontam
para os canônicos — **nenhum arquivo deve declarar duração/easing
literal novo**.

### 6.2 API JS — [IMPLEMENTADO]

`src/lib/motion.ts`:
- `MOTION_DURATION` — espelho em segundos dos `--dur-*`
  (instant 0.1 … cinematic 1.2; `slow` 0.8 marcado "sem equivalente
  --dur-*, uso excepcional").
- `EASE_*` — cubic-bezier equivalentes; `SPRING_*` para física.
- Variantes: `fadeIn*`, `slideIn*`, `staggerContainer/staggerItem`,
  `pageTransition`, `pageTransitionClean` (mobile-safe: só transform +
  opacity), `staggerGridContainer`, `gridItemEntrance`, `buttonMotion`,
  `cardHoverMotion`, `scrollReveal*`, `modal*`, `drawerSlide*`,
  `tableRowEntrance`, `metricReveal`, `metricsContainer`, `ctaGlow`,
  `scanLineEntry` (entrada única, nunca loop — Design Language §8),
  **`overlayFade` e `sectionReveal`** (substitutos canônicos do extinto
  motion-v2 — D-02).
- Hooks: `useTilt`, `useMagnetic`, `useCursorSpotlight`,
  `useGlobalCursorDepth`, `useIsTouchDevice` — todos com guard
  `useReducedMotion()` e desligamento em touch/coarse pointer.

### 6.3 Acessibilidade de motion — [IMPLEMENTADO]

`MotionConfig reducedMotion="user"` global; guards `useReducedMotion()`;
`@media (prefers-reduced-motion)` em `aurora-glass.css` (~L669–675) e
`motion-v2.css`; `html[data-perf="low"]` desativa tilt/3D/transições
(`useSidebarState`, NavLaunchTransition). **Status: pendente de
homologação visual** — critérios E1–E11 da matriz de evidências.

---

## 7. Componentes — estado de aplicação

| Camada | Escopo | Status |
|---|---|---|
| `src/components/ui/**` V1 (Button, Card, AuroraButton, KpiCard, PageTitleCard, Dialog, Modal, Drawer, Input, Select, Textarea, Badge) | Migrado para tokens L1–L6 (ONDA-006-T02) | [IMPLEMENTADO] — pendente homologação |
| `src/components/ui/v2/**` (5 primitivos) | Migrados de classes mortas `design-v2.css` para tokens semânticos; API inalterada | [IMPLEMENTADO] |
| `src/components/layout/**` (topbar, rail, sidebar, painéis, overlays) | Superfícies L4 + tokens L3/L6; dead code de estado ativo corrigido | [IMPLEMENTADO] |
| `src/components/{charts,kpi,onboarding}/v2`, `src/components/states`, `src/features/landing/v2` | Port V2 presente (untracked), flags em `src/config/feature-flags.ts`; `design.newMotion` inerte/documentada | [PROPOSTO/PARCIAL] — rollout por flag pendente de homologação |
| Demais features do app | Não migradas — Etapa 06+ do plano | [PENDENTE] |

Gate de enforcement contínuo: `npm run verify:design-tokens` (ratchet de
hex literais fora de `src/styles`).

---

## 8. Voz e tom

- **Idioma:** PT-BR; termos de produto em inglês convivem (Hub,
  Playbook, Roleplay, Copiloto IA, Command Palette) — [PROPOSTO].
- **Tom:** "central de comando" — executivo, preciso, energético,
  confiável; IA como copiloto. Atributos [PROPOSTO] derivados de
  evidência; arquétipo sugerido (Estrategista/Mago) a validar —
  [PENDENTE DE APROVAÇÃO HUMANA].
- **Regras de UX writing:** `identidade-visual/brand-system/08-GUIAS-DE-IMPLEMENTACAO/agentes-de-ia.md`
  (repositório principal).
- **Proibições de marca (derivadas):** hex fora de token; texto de marca
  ciano `#00D4FF` sobre fundo claro (usar `#0369A1`); gradiente de marca
  em corpo de texto; fotografia humana genérica; texto branco/preto puro.

---

## 9. Ativos oficiais (inventário)

| Ativo | Local | Status |
|---|---|---|
| Tokens L1 (CSS/JSON/TS) | `identidade-visual/birthhub360/tokens/birthhub360.{css,json,ts}` | [IMPLEMENTADO — fonte canônica] |
| Tokens de personagens | `identidade-visual/birthhub360/tokens/characters.*` | [EXISTENTE] |
| Logos | `identidade-visual/birthhub360/logos/` | [EXISTENTE — não auditados nesta etapa] |
| Personagens SVG | `identidade-visual/birthhub360/characters/` (29) | [EXISTENTE] |
| Brandbook/brand-system Genesis | `identidade-visual/brand-system/` (repo principal) + `identidade-visual/*.html` | [EXISTENTE — biblioteca oficial única, hierarquia Genesis aprovada em 2026-12-12] |
| Design lab público | `public/design-lab/**` | [PENDENTE] — atualizar somente após homologação (doc 04, Etapa 09) |

---

## 10. Documentação do conjunto identidade-unificada

| Doc | Conteúdo | Local |
|---|---|---|
| 00–06 | Diagnóstico, arquitetura L1–L6, design system, plano mestre 10 etapas, governança/homologação, decisões pendentes | `docs/design/identidade-unificada/` — **repo principal** (branch `feat/squad-100-criacao-20261125`); integração pendente |
| 07 | DE-PARA de tokens legado → L1–L6 + gate `verify:design-tokens` | `docs/design/identidade-unificada/07-DE-PARA-TOKENS.md` (esta worktree) |
| 08 | Este brandbook unificado | `docs/design/identidade-unificada/08-BRANDBOOK-IDENTIDADE-UNIFICADA.md` |

Manuais complementares a produzir na sequência da Etapa 09 (doc 04):
manual Icon3D, manual de tipografia, manual de cores/transparências,
manual de superfícies/profundidade, manual de motion/animações, manual de
acessibilidade, diretrizes para novas interfaces. Este brandbook é a
**base consolidada** — cada manual futuro deve citar os mesmos tokens e
não reintroduzir valores.

---

## 11. Pendências e riscos de marca

1. **Homologação humana obrigatória** — todo o conteúdo visual acima é
   [PENDENTE DE HOMOLOGAÇÃO]; NO-GO até parecer Silas (doc 05).
2. **Grafia do nome** (`Birthub 360°` × `Birth Hub 360°`, `°`×`º`) —
   decisão pendente; adotar a grafia homologada em todos os manuais.
3. **Paleta legada residual** — `--neon-lime*`, `--coolors-*` e afins
   mapeados no DE-PARA; remoção de consumidores legados é etapa
   posterior (ver 07-DE-PARA §2).
4. **`motion-v2.css`/`design-v2.css`** — CSS morto não importado;
   remoção segura após confirmar zero consumidores (registrado em T04).
5. **Contraste** — validar `.type-*` e neon-200/300/400 contra WCAG AA
   (Agente 34/Ari) antes de homologar; `--neon-*-100` nunca em texto.
6. **Reconciliação com `identidade-visual/brand-system/`** — duas árvores de
   documentação de marca (Genesis rascunho × identidade-unificada);
   este brandbook referencia ambas sem fundi-las — fusão é decisão do
   coordenador.
