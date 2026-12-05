# S02-ESCALA-GEOMETRIA — Escalas, radius e spacing: tokens, valores arbitrários e desvios

- **Missão:** B360-MISSAO-AURORA-UNITY-001 · Onda AU-O02 (Fase 0.1) · Slot AU-O02-S02 (Fontes e geometria)
- **Executor:** Agente 39 — Tina · **Data:** 2026-12-04 · **Modo:** LEITURA
- **Base:** `onda-037-catalogo-21-c1` @ `4a0c45071a92fa4abe3e960ae00a64c83369c59a`
- **Escopo:** geometria = radius, spacing, escala tipográfica de tamanho e valores arbitrários em CSS e `className`. Fontes em `S02-inventario-fontes.md`.

---

## 1. Tokens de geometria vigentes — FATO

### 1.1 Radius (`globals.css` @theme + :root)

| Token | Valor | Local |
|---|---|---|
| `--radius-card` | `16px` | `globals.css:913` |
| `--radius-card-lg` | `20px` | `globals.css:914` |
| `--radius-nav-item` | `var(--radius-nav-item-value)` = `12px` | `globals.css:915`, `:369` |
| `--radius-control` | `12px` | `globals.css:916` |
| `--radius-pill` | **não definido em globals.css** — definido em `identidade-visual/birthhub360/tokens/birthhub360.css:33` (`9999px`), carregado via `official-identity.css:1` | upstream |
| `--radius-modal` | **NÃO EXISTE** como token — apenas referenciado em `rounded-[var(--radius-modal)]` (1 ocorrência TSX) → resolve para `border-radius: var(--radius-modal)` indefinido = **sem efeito** (fallback inicial). FATO | — |

`official-identity.css:48` sobrescreve `--radius-nav-item-value: var(--radius-control)` (nav-item = 12px, mesmo valor).

`DESIGN.md:47-50` documenta aliases `--r-control/--r-card/--r-modal/--r-pill` — **esses nomes NÃO existem** em nenhum CSS carregado (grep `--r-control|--r-card|--r-modal|--r-pill` sem definição; apenas `--lux-r-*` em `luxury-tokens.css:99-104`, arquivo fora do bundle). Divergência documental: DESIGN.md usa nomenclatura `--r-*` que não corresponde aos tokens reais `--radius-*`.

### 1.2 Escala tipográfica de tamanho

Única escala `--text-*` vigente: `--text-h1..h6` (`globals.css:934-945`), clamps responsivos, com `--text-*--line-height` companions. **Não existem** tokens `--text-display/body/body-sm/label/data/mono` — lacuna já registrada no ADR AU-O01-S02 §4.4. Níveis documentados nos docs V2 (display/body/label/data) sem token correspondente.

### 1.3 Spacing

- **Não há tokens `--space-*`/`--spacing-*` customizados** em `globals.css` (grep `--space|--spacing` sem resultados de definição). O produto usa a **escala default do Tailwind v4** (base 0.25rem): `p-2/3/4/6/8`, `gap-1/1.5/2/3/4`, `px-*`, `py-*`, `mt/mb-*`.
- `DESIGN.md`/`DESIGN-SYSTEM.md` documentam escalas de espaçamento (`xs=4px…6xl=96px` no TOKEN-AUDIT §1 citando voice-hub tokens.ts) que **não são a fonte CSS** — o sistema real é o default Tailwind. Documentação×implementação divergentes na nomenclatura (ver §4).

## 2. Valores arbitrários — amostragem com contagens (FATO)

Comandos: `grep -rhoE <pattern> src/ --include="*.tsx" | sort | uniq -c`.

### 2.1 Radius em className (`rounded-*`)

| Padrão | Ocorrências | Classificação |
|---|---|---|
| `rounded-xl` | 984 | fora da escala de tokens (`xl`=12px Tailwind default) |
| `rounded` (sem sufixo) | 975 | default Tailwind 4px |
| `rounded-full` | 877 | pill — ok conceitual, mas ignora `--radius-pill` token |
| `rounded-lg` | 704 | Tailwind 8px |
| `rounded-md` | 128 | Tailwind 6px |
| `rounded-card` | 122 | **token** `--radius-card` (16px) |
| `rounded-control` | 22 | **token** `--radius-control` (12px) |
| `rounded-sm` | 15 | Tailwind 2px |
| `rounded-bl/tl/tr/br` | 37 | cantos direcionais |
| `rounded-[var(--radius-card)]` | 45 | token via arbitrário |
| `rounded-[var(--radius-control)]` | 29 | token via arbitrário |
| `rounded-[2rem]`/`[2.5rem]`/`[3rem]`/`[1.75rem]`/`[1.6rem]`/`[1.5rem]`/`[1.25rem]`/`[2.25rem]`/`[1.7rem]` | ~65 | **arbitrários sem token** (32–48px) |
| `rounded-[28px]`/`[36px]`/`[32px]`/`[14px]`/`[13px]`/`[12px]`/`[11px]`/`[10px]`/`[9px]`/`[6px]` | ~19 | px soltos arbitrários |
| `rounded-[inherit]` | 11 | ok |
| `rounded-[var(--radius-modal)]` | 1 | **token inexistente** (§1.1) |

**Leitura:** a escala canônica `--radius-card(16)/--radius-card-lg(20)/--radius-control(12)/--radius-pill(9999)` é usada, mas **convive com ~120 ocorrências de radius arbitrário** (rem/px soltos) e com a escala default Tailwind (`rounded`/`sm`/`md`/`lg`/`xl` = 4/2/6/8/12px) que **não foi mapeada** para os tokens `--radius-*` — ou seja, `rounded-xl` (12px) coincide numericamente com `--radius-control` mas `rounded-lg` (8px), `rounded-md` (6px), `rounded` (4px), `rounded-sm` (2px) são valores **fora da escala documentada** (12/16/20/9999). FATO de contagem; impacto visual = geometria inconsistente entre superfícies (hipótese de inconsistência visual, NÃO VERIFICADO render).

### 2.2 `border-radius` em CSS (`src/**/*.css`)

Top valores (ordem decrescente): `9999px`×53, `50%`×22, `12px`×18, `999px`×16, `6px`×16, `24px`×9, `var(--radius-pill)`×8, `20px`×8, `14px`×7, `8px`×6, `16px`×6, `10px`×6, `var(--r-sm)`×5, `18px`×5, `var(--radius-card,20px)`×4, `var(--radius-card)`×4, `var(--r)`×4, `28px 40px 28px 40px`×7 (organic shape), `22px`×4, `32px/28px/26px 36px…/clamp(...)`×~10, misc pequenos (3/7/13px) ~8.

- `var(--r)`/`var(--r-sm)` (9 ocorrências): definidos **apenas localmente** em `Landing360Impeccable.css:14-15` (`--r:14px; --r-sm:10px`) — escopo de página, não tokens globais.
- Valores `999px`/`9999px`/`50%` = pílulas/círculos — conceitualmente ok, mas bypassam `--radius-pill`.
- `border-radius` com 4 valores (`28px 40px 28px 40px`, organic) — assinatura "organic spatial" do Sidebar/landing; fora de qualquer escala token (FATO).

### 2.3 Spacing arbitrário em className

- Padrões `[...px/rem/%/vh/env/calc]` em utilitários de espaçamento (`p|m|gap|w|h|top|left|inset`): **~414 ocorrências** no total (grep `\b(p|px|py|pt|pb|pl|pr|m|mx|my|mt|mb|ml|mr|gap)-\[[^]]*\]`).
- Amostra dos mais frequentes: `m-[#00D4FF]`×17, `text-[10px]`×792 (tipografia, ver inventário de fontes §2.2 — na verdade `text-[` conta separado), `p-[2px]`×14, `p-[-10%]`/`m-[-10%]`×4, `pt-[10vh]`×2, `p-[48%]`×2, `m-[-16px]`×2, `pt-[env(safe-area-inset-top)]`, `pb-[calc(1.5rem_+_env(...))]` — a maioria são casos legítimos (posicionamento %, safe-area, cores arbitrárias `m-[#hex]` que na verdade são margin com cor — provável bug de classe ou uso intencional de margin-color? **HIPÓTESE:** `m-[#00D4FF]` parece classe malformada (margin com valor de cor) — 17+4+4+2+2+2+1+1 ≈ 30+ ocorrências de `m-[#...]`/`text-[#...]` arbitrários; verificar se são `text-[#...]` capturados pelo regex ou margins reais com cor).
- **Correção de leitura:** o regex `m-\[[^]]*\]` captura `m-[#00D4FF]` que é `margin` arbitrário com cor — improvável; mais provável é que o grep capturou `text-[#...]`? Não — pattern exige prefixo `m`. `m-[#00D4FF]` como classe Tailwind = `margin: #00D4FF` (inválido). Pode ser typo generalizado de `text-[#00D4FF]`→`m-[#...]`? Ou `marker`? **NÃO VERIFICADO** — registrar como achado para AU-O06/validação: ~30 classes `m-[#hex]` potencialmente inválidas. Amostra de arquivos necessária.

### 2.4 Tamanhos de fonte arbitrários (TSX)

`text-[Npx]` fora da escala `--text-h*`: `10px`×792, `11px`×558, `9px`×95, `13px`×16, `10.5px`×15, `8px`×6, `9.5px`×5, `8.5px`×4, `15px`×3, `14px`×2, e ~10 valores únicos ×1-2 (`7.5/11.5/12/12.5/13.5/15.5/16/26px`). **Total ~1.500 ocorrências** de font-size arbitrário — a escala `--text-h1..h6` cobre apenas headings; corpo/labels usam px soltos massivamente (FATO). Em CSS: `font-size:` px mais frequentes `12px`×27, `11px`×26, `10px`×24, `10.5px`×16, `14px`×14, `13px`×13 (amostra `src/**/*.css`).

## 3. Header e Sidebar — mapa de classes/tokens (T05)

### 3.1 Sidebar (shell do app)

| Componente | Arquivo | Classes/tokens-chave |
|---|---|---|
| `Sidebar` (orquestrador) | `src/components/layout/Sidebar.tsx:60-69` | `.bh-sidebar` wrapper; painel `w-[248px] border-r border-line/80`; mobile `.bh-sidebar--mobile` |
| `ModuleRail` (rail de ícones) | `src/components/layout/ModuleRail.tsx:18,94` | `RAIL_BUTTON` = `h-11 w-11 rounded-[12px] border` + `text-ink-2 hover:bg-surface-2`; rail `w-[68px] bg-surface/95 backdrop-blur-xl border-r border-line/80`; acentos `bg-brand/12`, `bg-brand-2/12`, `bg-neon-gold/12`, `bg-iris/12` + `shadow-[0_0_14px_color-mix(...)]` glow por módulo; barra ativa `w-[3px] rounded-r-full` |
| `ModuleNavPanel` (painel contextual) | `src/components/layout/ModuleNavPanel.tsx:34-36,158-170` | `ITEM` = `sidebar-nav-card rounded-[14px] px-3 text-[13.5px] tracking-[-0.012em]`; `ICON_WELL` = `h-[30px] w-[30px] rounded-[9px]`; header do painel `h2 font-display text-[14px] font-bold text-ink` + `p text-[10.5px] text-ink-2`; seções `font-mono text-[9px] uppercase tracking-[0.08em]`; item altura `h-[44px]` |
| `Sidebar.css` | `src/components/layout/Sidebar.css` | `.sidebar-nav-card` `border-radius:14px` `:13`; `.sidebar-subitems-pocket` `14px` `:137`; `.sidebar-rail-popover-card` `18px` `:149`; `.sidebar-footer-card` `16px` `:165`; acentos ativos por `color-mix(var(--color-brand|brand-2|neon-gold|iris) N%, …)` `:50-130`; `prefers-reduced-motion` `:254-264` |

**Observações:** radius do rail `rounded-[12px]` = `--radius-control` (coincidência numérica, não token); itens `rounded-[14px]`/`rounded-[9px]`/`rounded-[11px]` **fora da escala** `--radius-*`; tipografia do painel usa `text-[13.5px]`/`text-[14px]`/`text-[10.5px]`/`text-[9px]` arbitrários + `font-display`/`font-mono`/`font-sans` tokens; larguras `w-[68px]`/`w-[248px]`/`w-[30px]`/`h-[44px]` px fixos (não responsivos via token — breakpoint `lg:` controla visibilidade).

### 3.2 Topbar/header

| Componente | Arquivo | Classes/tokens-chave |
|---|---|---|
| `AppTopbar` (topbar principal sticky) | `src/components/layout/AppTopbar.tsx:85` | `header sticky top-0 z-20 h-14 sm:h-16 bg-surface/85 dark:bg-bg/85 backdrop-blur-xl border-b border-line/80`; título `h1 font-display text-sm sm:text-base text-brand-ink dark:text-brand font-bold` `:128`; command palette `rounded-full border … lg:flex` `:140`; relógio `font-mono … tabular-nums` `:163`; botões `rounded-full` com `border-[color:var(--color-border-subtle)]` |
| `AppBreadcrumbs` | `src/components/layout/AppBreadcrumbs.tsx` | (não auditado linha a linha —referenciado em AppTopbar:127) |
| `ExecutiveHeader` (hub executivo, usado por SocialSellingHub) | `src/components/layout/ExecutiveHeader.tsx:49-128` | `border-b border-line bg-background p-4`; abas `text-[11px] font-semibold rounded-lg`; título `h1 text-base font-bold font-display text-brand-ink dark:text-brand` `:99`; pill ativo `bg-brand-active text-on-brand` |
| `PageHeader` → `PageTitleCard` | `src/components/ui/PageHeader.tsx:16-19` | wrapper fino; delega a `PageTitleCard` (não auditado) |
| `CommandCenterHeader` | `src/components/ui/CommandCenterHeader.tsx:83` | wrapper `cn(className)` — sem estilo próprio de tipografia |
| `FloatingNavbar` | `src/components/ui/FloatingNavbar.tsx` | (não auditado linha a linha) |

**Observações:** topbar usa `font-display` (Sora) no `h1` do título da página — coerente com policing global; alturas `h-14/sm:h-16` fora de escala de espaçamento token; `rounded-full` generalizado em botões do topbar (pill — conceitualmente alinhado a `--radius-pill`, mas via utility default, não token).

## 4. Desvios contra ADRs e baseline (T06)

Baseline de comparação: ADRs AU-O01-S02 + `docs/design/TOKEN-AUDIT.md` (2026-09-30) + `DESIGN.md` + `FONTE-DE-VERDADE.md`.

| # | Desvio | Evidência | vs. baseline | Severidade |
|---|---|---|---|---|
| D1 | `font-black`/`font-extrabold` (568×) excedem range variável Inter/Sora (`400 800`/`100 800`) | §2.2 inventário-fontes | Novo (não coberto pelos ADRs) | Média — peso 900 pode sintetizar |
| D2 | `luxury-tokens.css` + `index.css` fora do bundle; `lux-*` consumido por landing luxury sem CSS carregado | §3.3 inventário-fontes | **Agravamento** do desvio JetBrains Mono já registrado — o arquivo é dead code; o problema real é landing luxury sem estilos | Alta (se landing luxury estiver em uso) — HIPÓTESE de impacto |
| D3 | `--radius-modal` referenciado (`rounded-[var(--radius-modal)]` ×1) mas **indefinido** → border-radius inválido silencioso | §1.1 | Novo | Baixa (1 ocorrência) — mas DESIGN.md:49 documenta `--r-modal` como se existisse |
| D4 | DESIGN.md documenta aliases `--r-control/--r-card/--r-modal/--r-pill` que **não existem**; tokens reais são `--radius-*` (+`--lux-r-*` mortos) | §1.1 | Documental×implementação | Baixa — documentação enganosa |
| D6 | Escala Tailwind default de radius (`rounded`/`sm`/`md`/`lg`/`xl` = 4/2/6/8/12px) **não mapeada** para `--radius-card/control/pill`; ~2.700 usos vs ~200 tokenizados | §2.1 | Novo | Média — inconsistência de geometria sistêmica |
| D7 | ~120 radius arbitrários rem/px + ~19 px soltos + cantos orgânicos 4-valores fora de escala | §2.1-2.2 | Novo | Média |
| D8 | ~1.500 `text-[Npx]` arbitrários (9–26px) — escala `--text-h1..h6` cobre só headings; corpo/labels sem token | §2.4 | Parcialmente previsto (lacuna `--text-body/label/data` já no ADR) | Média — dívida tipográfica conhecida, quantificada aqui |
| D9 | `border-radius` CSS com `999px`/`9999px`/`50%` massivos (107×) bypassam `--radius-pill` | §2.2 | Estilístico | Baixa |
| D10 | Spacing 100% default Tailwind (sem `--space-*`); ~414 arbitrários de espaçamento/posição (a maioria casos legítimos: %, safe-area, calc) | §1.3, §2.3 | Documental (docs citam escalas `xs..6xl` que não são tokens CSS) | Baixa-Média |
| D11 | `m-[#hex]` ~30 ocorrências — classes margin com valor de cor, prováveis typos de `text-[#hex]` | §2.3 | Novo | A verificar — pode ser inválido |
| D12 | TOKEN-AUDIT (2026-09-30) **parcialmente resolvido**: `tokens.ts` duplicado consolidado em re-export (`components/tokens.ts` → `design-system/tokens.ts`, 85 linhas); Montserrat/spring/radius/fontFamily **removidos**; paleta atual neon `#00D4FF/#FF2D9B/#FFC107` | `src/features/voice-hub/components/{tokens.ts,design-system/tokens.ts}` | Resolvido | — (registrar convergência) |
| D13 | TOKEN-AUDIT residual: `colors.brand='#ff5618'` (laranja tenant), `light.bg='#f8fafc'` vs `#F4F7FB` canônico, `dark.surface='#0f172a'` vs `#14141A` | `design-system/tokens.ts:67,78-83` | Residual | Baixa — feature-level, documentado |
| D14 | Comentário×código `globals.css:1184-1189` (h4-h6 "Inter" vs Sora real) — **permanece** | globals.css | Já registrado AU-O01-S02; confirmado no HEAD | Baixa (doc) |
| D15 | Policing `globals.css:1866-1990` força cor de título neon/AA em TODOS os headings — conflita com alvo do slot (H4–H6 ink, H2/H3 semânticos) | globals.css | Conflito normativo já escalado ao 00 | Alta (decisão pendente) |
| D16 | `public/fonts/brand/nunito-*` (10 woff2) sem `@font-face` — peso morto | §1.1 inventário-fontes | Novo | Baixa (higiene) |
| D17 | design-lab `core.css` Inter `100 900` vs oficial `400 800` | §1.1 | Fora de produção | Informativo |

## 5. Cobertura e limitações

- Amostragem `grep` sobre `src/**/*.tsx` e `src/**/*.css` — contagens exatas dos padrões, mas **sem render/build** (modo LEITURA). Classes dentro de strings condicionais/template literals podem estar sub/super-contadas.
- `ModuleNavPanel.tsx`, `ExecutiveHeader.tsx`, `AppTopbar.tsx` auditados por grep+leitura parcial; `AppBreadcrumbs.tsx`, `PageTitleCard.tsx`, `FloatingNavbar.tsx`, `MobileNav*.tsx` **não auditados linha a linha** — NÃO VERIFICADO.
- CSS de landing (`Landing360*.css`, `LandingHeroN1.css`, `LandingInnovative.css`, voice-hub) tem centenas de `font-family`/`border-radius`/`font-size` próprios — inventariados por contagem, não por leitura integral.
- Itens 8–10, 18, 30 do checklist de 100: sem fonte (ver `S04-matriz-100-itens.md` §4) — NÃO VERIFICADO.
- Worktrees `devin-*` (NEXUS PRIME) não auditadas — escopo disjunto.
