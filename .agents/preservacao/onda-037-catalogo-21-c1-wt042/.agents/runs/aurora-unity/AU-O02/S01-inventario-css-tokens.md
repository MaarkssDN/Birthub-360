# AU-O02-S01 — Inventário CSS e Tokens (MODO LEITURA)

- **Missão:** B360-MISSAO-AURORA-UNITY-001 · Onda AU-O02 (Fase 0.1 — baseline e inventário)
- **Slot:** AU-O02-S01 — CSS e tokens
- **Executor:** Agente 33 — Célia (Design System — tokens semânticos)
- **Modo:** LEITURA — somente leitura, pesquisa e relatório. Nenhum comando mutante, instalação ou job com estado executado.
- **Base Git:** branch `onda-037-catalogo-21-c1` · HEAD `4a0c45071a92fa4abe3e960ae00a64c83369c59a` · worktree suja de outras missões (não tocada)
- **Data:** 2026-12-04 (sessão Devin)
- **Status:** ENTREGUE PARA REVISÃO — sem autoaprovação; aguarda consolidação do Agente 00 → Silas
- **Antecessor direto:** `.agents/runs/aurora-unity/AU-O01/S01-ADR-autoridade-tokens.md` (ADR-001 proposto) e `.agents/handoffs/AU-O01-S01-celia.md` — este inventário **confirma independentemente** as divergências D1–D7 e adiciona achados N1–N8 (§4.2).

---

## T01 — Preflight

| Item | Valor | Evidência |
|---|---|---|
| ID real | 33 — Célia | `.agents/MISSAO_ATIVA-AURORA-UNITY.md:41`; `.agents/MATRIZ_PROPRIEDADE.md:51` |
| Gate | Fase 0.1 (AU-O02) autorizada em modo LEITURA; Fase 1+ BLOQUEADA; NO-GO global | `.agents/MISSAO_ATIVA-AURORA-UNITY.md:8,13-15` |
| Locks | NEXUS PRIME (`devin-*` worktrees, escopo disjunto), BIRTH ZERO, BIRTH FORGE; ONDA-035/037 no checkout — sujeira preservada | `.agents/MISSAO_ATIVA-AURORA-UNITY.md:29-32` |
| Ownership | `src/styles/**`, `src/components/ui/**`, tailwind config → agente `33` na matriz; `src/styles/AGENTS.md:5` e lock citam "Agente 03" — divergência já registrada no AU-O01 (R1), mantida como pendência do 00 | `MATRIZ_PROPRIEDADE.md:51`; `src/styles/AGENTS.md:5`; `MISSAO_ATIVA-AURORA-UNITY.md:29` |
| Modo permitido | LEITURA: pesquisa + Markdown em `.agents/runs/aurora-unity/AU-O02/` e handoff em `.agents/handoffs/` | prompt do slot |
| Baseline | HEAD `4a0c4507` confirmado via `git log -1`; `git status -sb` mostra branch `onda-037-catalogo-21-c1` com modificações/untracked de outras missões — **não auditadas, não tocadas** | `git status`, `git log` |
| Incidente conhecido | Despacho duplicado de slots AU-O02 registrado em `MISSAO_ATIVA-AURORA-UNITY.md:76` — este artefato é a versão do slot S01 por 33-Célia; consolidação por slot é do 00 | — |

## T02 — Estado atual do escopo e trabalhos equivalentes

### 2.1 CSS presentes no HEAD (checkout `onda-037-catalogo-21-c1`)

`git ls-tree HEAD src/styles/` → exatamente 3 arquivos de estilo + AGENTS.md:

| Arquivo | Linhas | Importado por | Status |
|---|---|---|---|
| `src/styles/globals.css` | 1.990 | `src/main.tsx:11` | **ATIVO — autoridade técnica** |
| `src/styles/official-identity.css` | 520 | `src/main.tsx:12` | **ATIVO — adaptadores canônicos** |
| `src/styles/luxury-tokens.css` | 331 | somente `src/index.css:2` | **ÓRFÃO** (index.css sem importador) |
| `src/index.css` | 8 | nenhum entrypoint | **ÓRFÃO** (só comentários o citam) |

CSS de feature (fora de `src/styles/`, importados por componentes — **13 arquivos, ~13.656 linhas**):

| Arquivo | Linhas | Importador |
|---|---|---|
| `src/components/layout/Sidebar.css` | 273 | `Sidebar.tsx:5` |
| `src/components/ui/ModuleAgentWidget.css` | 8 | `ModuleAgentWidget.tsx:4` |
| `src/features/design-lab/neon-tokyo-buttons/neon-tokyo-buttons.css` | 119 | `NeonTokyoButton.tsx:17` |
| `src/features/hub/hub-orbit.css` | 713 | `HubScreen.tsx:27` |
| `src/features/landing/components/hero-n1/LandingHeroN1.css` | 1.230 | `LandingHero.tsx:6` |
| `src/features/landing/pages/Landing360.css` | 1.352 | `Landing360.tsx:81` |
| `src/features/landing/pages/Landing360Impeccable.css` | 920 | `Landing360Impeccable.tsx:52` |
| `src/features/landing/pages/LandingAdaptive.css` | 4.418 | `Landing360.tsx:80` |
| `src/features/landing/pages/LandingCinematic.css` | 1.326 | `Landing360.tsx:82` |
| `src/features/landing/pages/LandingConversionV5.css` | 643 | `Landing360.tsx:84` |
| `src/features/landing/pages/LandingRegenerationV4.css` | 2.504 | `Landing360.tsx:83` |
| `src/features/voice-hub/pages/LandingInnovative.css` | 150 | `LandingInnovative.tsx:23` |

### 2.2 CSS ausentes no HEAD — presentes em branches (leitura via `git show`/`git ls-tree`, read-only)

| Arquivo | `feat/pend140-dashboard-ui-aurora-v2` | `integracao/identidade-unificada` | `agente/30-aurora-glass-v32` |
|---|---|---|---|
| `aurora-glass.css` | ✅ 481 linhas (v3.1) | ✅ **715 linhas (v3.2)** | ✅ (versão NÃO VERIFICADA) |
| `design-v2.css` | ✅ 193 linhas | ✅ 193 linhas | ❌ |
| `motion-v2.css` | ✅ 49 linhas | ✅ ~49 linhas (editada, auto-documenta como morta) | ❌ |

**Fato novo:** `integracao/identidade-unificada` é a branch que contém os 6 CSS de `src/styles/` simultaneamente e já carrega `src/components/ui/v2/**` + `src/components/states/v2/**` migrados para tokens oficiais. É a melhor candidata a branch de integração — **NÃO VERIFICADO** se é a base oficial decidida pelo 00.

**Ampliação do inventário de branches (verificação complementar, read-only):** `design-v2.css` e `motion-v2.css` também existem, com **blobs idênticos**, em `preservacao/preview-design-v2` e `agente/33-componentes-base` (blob `884ca532…`/`e610d11b…`, iguais aos de `feat/pend140-dashboard-ui-aurora-v2`); `src/components/ui/v2/index.ts` também é o mesmo blob `2119b729…` nessas três branches. `integracao/identidade-unificada` diverge: `design-v2.css` blob `208ea7a7…`, `motion-v2.css` blob `73abf028…`, `ui/v2/index.ts` blob `310d5cd2…`. `preservacao/preview-design-v2` tem `src/config/feature-flags.ts` (blob `40951197…`) e `src/lib/motion-v2.ts` (blob `b763ad2b…`); `agente/33-componentes-base` tem `ui/v2/**` + `motion-v2.ts`, mas não tem `feature-flags.ts` nem `aurora-glass.css`. `feat/pend140-dashboard-ui-aurora-v2` tem `ui/v2/**` + `motion-v2.ts` + `aurora-glass.css`, mas não tem `feature-flags.ts`. Conclusão: há **duas linhagens preservadas** — (a) preview/componentes V2 (`preservacao/preview-design-v2`, `agente/33-componentes-base`, parcialmente `feat/pend140`) e (b) integração reconciliada (`integracao/identidade-unificada`) com blobs divergentes e aurora-glass v3.2.

### 2.3 Fontes de tokens canônicos (presentes no HEAD)

| Fonte | Papel | Evidência |
|---|---|---|
| `identidade-visual/v2/FONTE-DE-VERDADE.md` | Autoridade normativa | cabeçalho de escopo; paleta Neon §3 |
| `identidade-visual/birthhub360/tokens/birthhub360.css` | Tokens canônicos `--color-heading-*`, `--palette-*`, `--color-*` (dark L9-117, light L119-186, dark explícito L188-249, `.bh-card/.bh-heading` L251-276) | importado por `official-identity.css:1` |
| `identidade-visual/birthhub360/tokens/characters.css` | Paletas `--char-*` dos 9 personagens (473 linhas) | importado por `official-identity.css:2` |
| `identidade-visual/v2/03-design-system/tokens/birthhub360-v2.css` | Tokens V2 "PROPOSTA — PENDENTE DE HOMOLOGAÇÃO" | **worktree corrompida — ver N1** |
| `identidade-visual/v2/03-design-system/tokens/birthhub360-v2.json` | Espelho JSON dos tokens V2 (íntegro, 12.684 B) | lido OK |
| `identidade-visual/v2/04-motion/motion-tokens.css` + `.json` | Tokens `--motion-*` V2, "PROPOSTA — PENDENTE DE HOMOLOGAÇÃO" | lido; sem importador encontrado |
| `src/config/brand.ts` | Espelho TS da identidade (`BRAND.colors`) | `brand.ts:1-40` |
| `src/lib/motion.ts` | Constantes TS de motion (EASE_*, MOTION_DURATION, SPRING_*) referenciadas por motion-tokens | existe no HEAD |

### 2.4 Trabalhos equivalentes anteriores

- `docs/design/TOKEN-AUDIT.md` — auditoria Voice-Hub × globals.css (2026-09-30); já conclui "o bloco `@theme` do globals.css é a fonte autoritativa de tokens CSS" (~L115).
- `.agents/missions/33-celia-design-tokens-v2.md` — missão original que originou `design-v2.css` e a ilha `ui/v2`.
- Handoffs Aurora Glass: `.agents/handoffs/devin-para-00-preservacao-aurora-glass-v3-20261127.md` (patch `v3-worktree.patch`), `01-para-humano-aurora-glass-onde-1-matriz-decisao-20261128.md`, `02-...-conclusao-20261128.md`.
- `docs/design/BIRTHHUB-360-DESIGN-LANGUAGE.md`, `docs/design/BIRTHHUB-360-DESIGN-SYSTEM.md`, `docs/BrandConstitution.md` — citados por `luxury-tokens.css:9-11`.

## T03 — Inventário detalhado por arquivo

### 3.1 `src/styles/globals.css` (1.990 linhas — ATIVO)

| Faixa | Conteúdo | Linhas |
|---|---|---|
| Header + `@import "tailwindcss"` | Tailwind v4 via `@tailwindcss/vite` (`package.json:141,363`); comentário saneamento BT360-DT-0020 | 1-5 |
| `@font-face` ×14 | Inter (latin-ext, latin) + IBM Plex Mono (400/500/italic × latin-ext/latin) self-hosted em `/fonts/` | 6-198 |
| `:root` (light base) | Paleta Neon (`--neon-blue/pink/gold/black/white/text/card-bg/card-border`, `--neon-lime` L222); tons light (`--light-pink/blue/gold`); superfícies (`--bg:#f0efe9` L236 — **não é `#F4F7FB`**); `--ink/--ink-2/--line/--border-input/--line-strong/--brand-text/--focus-ring`; `--midnight/--sunset/--red-violet/--gold/--white`; marca (`--brand:#00d4ff`, `--brand-2:#ff2d9b`, `--on-brand`, `--iris:#8b5cf6` L269, `--orbit-blue`, `--red/--pink/--warn/--ok`); gradientes (`--grad-titles/--grad-cta/--grad-brand`); `--info` L286; nav accents `--nav-c-*` L291-298 (**referenciam `--coolors-*` que só existem em `.dark` — ver N2**); `--accent-violet/cyan/pulse`; `--critical` e família `-active` (`--ok-active`, `--warn-active`, `--info-active`, `--success-active` L326-361); shadows `--shadow-*-value`; `--radius-nav-item-value`; fontes `--font-brand-sans/display/mono` L373-382; title/subtitle colors L376-380; motion tokens `--duration-instant..slowest`, `--ease-standard/enter/exit/emphasized` L390-399 | 200-400 |
| Utilitários legadas soltas (fora de layer) | `.badge-coolors*` (yellow/orange/pink/purple/blue), `.text-gradient-coolors*`, `.glow-coolors-*`, `.grad-text`, `.glow-text`, `@keyframes balloon-explode`, `.balloon-item` | 402-571 |
| `.dark` | Sobrescreve superfícies (`--bg:#0d0d0d` L580, `--surface:#14141a`), `--ink:#70d6ff`, `--coolors-*` L592-596, marca, `--nav-c-*` dark, `--ok` clareado, `--critical`/`--critical-active`/`--info`/`--ok-active`/`--warn-active`/`--info-active` recalibrados AA, shadows dark, `--accent-violet/cyan/pulse` dark | 572-719 |
| `@theme` (Tailwind v4) | `--font-sans/display/mono`; `--color-neon-*`; `--color-light-*`; `--color-obsidian/midnight/sunset/red-violet/gold/white/snow/parchment`; `--color-iris/orbit-blue` (+`-active`); `--color-red/pink` (+`-active`); `--color-ring/focus-ring/input/line-strong`; aliases shadcn `--color-background/foreground/border/primary/muted` L782-786; `--color-success/warning/danger/info`; neutros `--color-bg/surface*/overlay/ink*/line/brand/brand-2`; `--color-critical(-active)`; `--color-on-brand/brand-active/brand-ink/brand-2-active`; `--color-warn/ok/info-active/success-active/warning-active/danger-active`; `--color-ok-solid/info-solid/warning-solid` (botões sólidos AA); `--color-soft`; `--shadow-*`; `--shadow-glow-*`; `--color-accent-*/pulse`; `--color-btn-danger(-hover)`; `--radius-card/card-lg/control`; escala `--text-h1..h6` + `--line-height` L934-945; `--animate-*` L947-956; `@keyframes` internos L958-1072 | 721-1072 |
| `@layer base` | `body` (font, bg gradientes radiais de marca, `overflow-x:hidden`); `*` font-family; headings `h1-h6/[role=heading]/.font-display/[class*=title]` → `--font-brand-display` + `--title-color-default`; `.neon-title-blue/pink/gold`, `.neon-gradient-title`, `.neon-btn-cta/.btn-cta-neon`; escala `h1-h6` via `--text-h*`; `button/a` transition 180ms; `:focus-visible` baseline; `::selection`; `.glass-panel(-elevated)`, `.glass-card(-interactive)` | 1073-1401 |
| `@layer components` | `.bh-page`, `.bh-page-stack`, `.bh-section`, `.bh-surface-elevated`, `.bh-metric`, `.bh-label` | 1402-1439 |
| `@layer utilities` | `.bg-gradient-orbit5`, `.text-gradient-brand`, `.shimmer-bg`, `.hover-lift`, `.bh-state-default/hover/active/focus/selected/disabled/loading/success/warning/error` | 1441-1572 |
| `@custom-variant dark` | `&:where(.dark, .dark *)` — habilita `dark:` utilities | 1574 |
| `@media (prefers-reduced-motion: reduce)` global | Zera animation/transition com `!important` documentado | 1582-1598 |
| Não-layered (vencem layers) | `.bh-display/.bh-headline/.bh-data`, `.bh-surface/.bh-glass/.bh-card`, `.bh-focus`, `.bh-orbit-ring` (+guarda reduced-motion); bloco "Vancouver Plus" `.vancouver-*`, `.gradient-text`, `.animate-on-load-*`, `@keyframes vancouverFadeUp`; `:root:not(.dark)` overrides Vancouver light L1826-1864 | 1600-1864 |
| **Brand policing (não-layered, fim do arquivo)** | `html body :is(h1..h6,[role=heading],.font-display,[class*=title])` → display font; mesma lista `:is(.text-white,.text-black,.text-ink,.text-slate-900,...)` → `--title-color-default`; `.neon-title-gold/.text-gold` → gold; `.neon-title-pink/.text-pink` → pink; `.neon-title-blue/.text-neon-blue` → cyan; subtítulos (`[class*=subtitle]`, `.text-subtitle`, `.card-subtitle`, `[data-slot=description]`, `header p`, `.page-subtitle`, `h*+p`) → `--subtitle-color-default` + bloqueio de classes neutras | 1866-1990 |

**Observações de cascata interna:**
- O `@theme` gera variáveis em `:root` que vêm **depois** do `.dark` explícito no arquivo; por isso tokens reativos usam indireção `var(--x)` (padrão documentado em L280-285, L791-795) — `.dark` vence por especificidade de classe vs `:root` do `@theme` apenas quando o valor é indireção; hex cru no `@theme` **não** seria sobrescrito. Ex.: `--color-info: var(--info)` (L796) e não `#3b82f6`.
- `--color-gold` é definido **duas vezes** no mesmo `@theme`: L749 `#ffc107` e L856 `var(--brand)` — a segunda vence dentro do bloco; depois `official-identity.css:248` redefine para `var(--color-heading-gold)` — **três camadas de definição** (ver N7).
- `--color-red-violet`: `:root --red-violet:#8b5cf6` (L260) ≠ `@theme --color-red-violet:#ff2d9b` (L748) ≠ `official-identity --color-red-violet: var(--color-heading-iris)` (=#8B7DFF, L254). Três valores distintos para "red-violet/iris" conforme a camada (ver N8).

### 3.2 `src/styles/official-identity.css` (520 linhas — ATIVO)

| Faixa | Conteúdo | Linhas |
|---|---|---|
| `@import` canônico | `birthhub360.css` + `characters.css` | 1-2 |
| Adaptadores de compatibilidade | `:root, html.light, html.dark, [data-theme]` → remapeia **todos** os vars de plataforma (`--bg/--surface*/--ink*/--line*/--border-input/--brand/--brand-2/--brand-text/--on-brand/--focus-ring/--iris/--red-violet*/--orbit-blue/--gold/--pink/--red/--warn/--ok/--info/--critical/--accent-*/--pulse/--font-brand-*/--shadow-card-value/--radius-nav-item-value/--neon-*/--coolors-*`) para tokens `--color-*`/`--palette-*` canônicos | 6-61 |
| `html.dark`/`[data-theme=dark]` | `--on-brand` fixo | 62-65 |
| Light overrides | `html.light`/`:root.light`/`[data-theme=light]` → `--brand:#0369a1`, `--color-interactive-*`, `--color-heading-gold:#92400e`, `--ink-2:#475569` etc. | 67-84 |
| Remaps de utilities | `.text-brand`, `.text-ink-2`, `.vancouver-gradient-text/.gradient-text`, `.vancouver-btn-outline` em light | 86-107 |
| Utilities de compatibilidade | `.text-brand-ink`, `.text-gold`, `.text-pink`, `.text-iris-active`; `body` font-features | 110-125 |
| `.bh-landing-card` / `.bh-platform-card` | Cards com `--card-accent` via `--page-accent`/`data-accent` (gold/pink/iris/success/danger/blue/neutral/brand/cyan); transição, hover, reduced-motion | 126-196, 236-241, 321-327, 475-486 |
| `.bh-official-control` | font + focus-visible + autofill + aria-invalid | 197-211 |
| `@media prefers-reduced-motion` | `.bh-platform-card`, `.bh-official-control` | 212-219 |
| Ring utilities | `[class*=ring-focus-ring]`/`[class*=ring-ring]` → `--tw-ring-color` | 221-224 |
| Dark `-active` | `--ok/info/critical/warn/success/warning/danger-active` → heading tokens | 225-234 |
| **Segundo bloco adaptador** | Re-sobrescreve `--color-white/snow/gold/neon-*/red-violet/iris-active/brand-ink/brand-active/radius-card-lg/glow-*/grad-titles` para canônicos — **vence o `@theme` do globals por ordem de cascata** | 242-262 |
| **Remaps AA de arbitrary values (light)** | Seletores literais `.text-[#00D4FF]`, `.text-[#FF2D9B]`, `.text-[#F59E0B]`, `.text-[#8B7DFF]`, `.text-[#EF4444]` (e variantes lowercase/`html:not(.dark)`) → tons escurecidos AA | 267-315 |
| `[data-page-accent] .bg-white` | → `var(--color-surface)` | 317-319 |
| Catálogo de componentes | `.bh-glass`, `.border-glow-{brand,cyan,pink,gold}`, `.shadow-glow-{blue,pink,gold}`, `.text-gradient-{brand,cta}`, `.bg-orbit-conic`, `.badge-coolors-{yellow,blue,pink,iris,green}`, `.btn-neon-cta`, `.btn-vancouver-outline` | 329-472 |
| **Piso WCAG AA (Onda 1, A4)** | `html:not(.dark) .text-emerald-500`→`--color-ok-solid`; `.text-amber-500`→`--color-warning-solid`; `.text-indigo-400`→`--iris`; `.text-[var(--nav-c-teal)]`→color-mix; `html.dark .bh-platform-card .text-slate-500`→`--ink-2`; `html.dark .bg-critical/10.text-critical`→color-mix; `html:not(.dark) .bg-warning-active`→`--on-brand`; `.bg-brand.text-white`→`--on-brand` | 488-520 |

**Observação estrutural:** `official-identity.css` é, na prática, a **autoridade runtime de cor**: seus adaptadores `:root/html.*/[data-theme]` redefinem as variáveis que o `@theme` do globals gerou (cores `--color-*`), e os blocos light/dark de `birthhub360.css` (importado na L1) ditam os valores canônicos por tema. O `@theme` do globals segue sendo a autoridade de **geração de utilities** (nomes de classes), mas os **valores** renderizados vêm majoritariamente dos tokens `birthhub360.css`. Isso refina (não contradiz) o ADR-001: globals = autoridade técnica de *tokens/utilities*; birthhub360.css+official-identity = autoridade de *valores de marca em runtime*.

### 3.3 `src/styles/luxury-tokens.css` (331 linhas — ÓRFÃO)

- `:root` `--lux-*` L14-116: superfícies obsidian (`--lux-obsidian:#0d0d0d`, `--lux-titanium:#14141a`…), neon (`--lux-neon-blue/gold/pink/iris/lime/danger`, `--lux-gold-soft/light/deep`), tintas (`--lux-snow/ink-*`), fontes (`--lux-font-display/body/mono` — **JetBrains Mono antes de IBM Plex Mono**, L51), tracking, gradientes (`--lux-grad-titles/cta/gold/blue/orbit/glass`), bordas/glows/sombras, escala de raios `--lux-r-*`, motion `--lux-ease-*`/`--lux-duration-*` (180/280/750ms).
- Classes `.lux-*` L123-331: `.lux-headline-{hero,gold,blue}`, `.lux-hud-tag(-cyan)`, `.lux-card-frosted`, `.lux-btn-{primary,secondary}`, `.lux-focus-ring`.
- `@media prefers-reduced-motion` L267-280; classes de imutabilidade `.immobile-element`, `.table-sticky-header`, `.numeric-tabular-cell`, `.motion-gpu`, `.action-critical-firm` L287-331.
- **Sem variantes light** (só `:root` escuro).
- **Órfão confirmado estaticamente:** único importador é `src/index.css:2`; `src/index.css` não é importado por `main.tsx` (L11-12), `index.html`, vite config ou qualquer entry — grep repo inteiro só acha comentários (`useReducedMotion.ts:6` ×2). **NÃO VERIFICADO em runtime** (sem build/job — modo LEITURA).

### 3.4 `design-v2.css` (193 linhas — SOMENTE EM BRANCHES)

- `:root` L~10-95: paleta **navy/gold/off-white própria** (`--navy-900:#0a0f1e`…`--navy-500`, `--gold-700..100`, `--offwhite-50..500`), escalas semânticas (`--success/warning/danger/info-100/400/500/700`), superfícies semânticas `--v2-bg/fg/card-bg/card-fg/muted-fg/border-*`.
- `.dark` L~97-135: inverte off-white e semânticos.
- **Segundo bloco `@theme`** L~140-190: `--color-navy-*`, `--color-gold-*` (escala — colide conceitualmente com `--color-gold` do globals), `--color-offwhite-*`, `--color-{success,warning,danger,info}-*`, `--color-card/card-foreground/muted-foreground/border-*` → utilities Tailwind `bg-card`, `text-muted-foreground` etc.
- Utilities z-index `.z-dropdown`…`.z-toast` (z-1000…1080).
- **Status efetivo:** não importado por nenhum entrypoint em `feat/pend140` nem em `integracao/identidade-unificada` (grep de imports). Na branch de integração, `src/components/ui/v2/{Button,Card,Dialog}.tsx` trazem comentários de que as dependências de design-v2.css "foram substituídas"/"removida" → **CSS morto candidato a remoção**, e o risco D1 (dupla `@theme`) é latente: só se materializa se alguém o importar.

### 3.5 `motion-v2.css` (~49 linhas — SOMENTE EM BRANCHES)

- `.motion-v2-interactive`, `.motion-v2-spinner` + `@keyframes motion-v2-spin` + guarda `prefers-reduced-motion`.
- Em `feat/pend140`: consome `--duration-fast/normal/instant` e `--ease-standard` (definidos em `globals.css:390-399`).
- Em `integracao/identidade-unificada`: **auto-documenta-se como CSS morto** — "o arquivo NÃO é importado por nenhum entrypoint — é CSS morto mantido apenas porque as classes `.motion-v2-*` ainda são referenciadas pela ilha V2 (`states/v2`)... A remoção física/merge em aurora-glass.css pertence ao dono de `src/styles/**`" (cabeçalho do arquivo). Consome `--dur-fast/--dur-base`/`--ease-standard` (ponte L6 definida no aurora-glass v3.2, ver §3.6).
- No HEAD: `src/components/motion/MotionWrapper.tsx` existe; **não existem** `src/components/ui/v2`, `src/components/states/v2`, `src/lib/motion-v2.ts`.

### 3.6 `aurora-glass.css` (481 linhas v3.1 em pend140 · **715 linhas v3.2** em integracao — SOMENTE EM BRANCHES)

**v3.1 (`feat/pend140-dashboard-ui-aurora-v2`, 481 linhas):**
- `:root` L~10-52: vidro (`--glass-blur/blur-strong/tint*/border*/highlight*`), profundidade (`--depth-1..4`), halos (`--halo-cyan/pink/gold/iris`), motion (`--motion-fast:160ms/base:240ms/slow:360ms`, `--ease-out-expo`, `--ease-spring-soft` — spring elástico, atrito com TOKEN-AUDIT "banned", ver D6).
- `.dark` L~54-69: overrides de vidro/profundidade.
- Classes: `.aurora-glass(-strong/-subtle)`, `.aurora-halo-*`, `.icon-3d` (+`-sm/md/lg/xl`, `-cyan/pink/gold/iris/ok/warn`, `-active`), `.aurora-icon-well`, `.bh-app-canvas`.
- Regras globais: transição padrão para `button:not([class*=transition])` e `a[class*=bh-]`; `.bh-interactive:active`; `:focus-visible` com halo; `::-webkit-scrollbar`; `::selection`.
- **Overrides de propagação:** `.bh-platform-card:not(.bh-landing-card)` → vidro (intencional, "carrega depois" de official-identity); `.bh-module-rail`, `.bh-module-panel`, `.bh-topbar`.
- Seção v3.1 `:root` L~345+: `--aurora-grad-{soft,title,iris}`, `--neon-text-{cyan,pink,gold,iris}` ("neon suave" AA); `.aurora-kicker`, `.aurora-title`, `.text-neon-*`; `[data-page-accent]` remaps de `text-white/slate-*` → tokens; `.aurora-glass-pop`, `.aurora-scrim`, `.aurora-kpi`, `.aurora-skeleton`, `.aurora-row-hover`; guardas reduced-motion.
- **Divergência documental:** cabeçalho diz "Importado DEPOIS de globals.css e luxury-tokens.css em index.css" — **falso**: index.css é órfão; na prática `main.tsx` da branch importa `globals → official-identity → aurora-glass` (sem luxury-tokens).

**v3.2 (`integracao/identidade-unificada`, 715 linhas):**
- Mesma base v3.1 + **seção L3/L4** (~L486-660): tokens semânticos `--type-display/heading/subtitle/body/kpi/meta/link/active/code`; escalas de neon por intensidade `--neon-{cyan,pink,gold,iris}-{100,200,300,400}` (100 = canônica pura só para fill/borda; 200-400 = color-mix para texto/estados); utilities `.type-*`.
- Guards de performance: `html[data-perf="low"]` desliga blur das superfícies aurora.
- **Ponte de motion L6** (~L680-715): `--dur-instant/fast/base/slow/cinematic` + easings; aliases de compatibilidade `--motion-fast: var(--dur-fast)`, `--duration-fast: var(--dur-fast)`, `--duration-normal: var(--dur-base)` — **redefine tokens legados do globals em runtime** quando o arquivo é carregado (comentário: "Ponte de compatibilidade").
- Declaração explícita: "Fonte cromática: SOMENTE tokens oficiais L1/L2... Nenhum hex literal aqui — tudo via var()/color-mix."

**Consumidores no HEAD:** `aurora-*`, `icon-3d`, `text-neon-*` → **0 ocorrências** em `src/**/*.tsx` (grep). No HEAD só existe `b360-aurora-inner` (LandingAdaptive.css:189+, Landing360.tsx ×4) — namespace distinto, não relacionado ao aurora-glass.css.

### 3.7 Tokens canônicos intermediários

- `birthhub360.css` (276 linhas): valores `--color-heading-{cyan,blue,gold,pink,iris,success,danger}`, `--palette-neon-*`, `--palette-*` de superfície, `--color-{background,surface*,text-*,border-*,brand-*,interactive-*,focus*,success,warning,danger,info,border,primary,accent}`, gradientes `--grad-*`, glows `--glow-*`, sombras, raios; **blocos light (L119-186) e dark (L188-249)** com `color-mix` para AA; `.bh-card/.bh-heading/.bh-kicker` com `data-accent` e `!important` (L251-276). Header: "Hierarquia: Brandbook > Manual Visual > Manual de Produto > Catálogo".
- `characters.css` (473 linhas): `--char-{orbit,nexus,aria,vanguard,oracle,core,spark,echo,sudo}-*` — halos, gradientes de card por personagem.
- `birthhub360-v2.css/json` (em `identidade-visual/v2/`): proposta V2 com `--bh-version:"v2.0-proposal"`, paleta fixa Neon C02 + rampas semânticas dark/light, escala `--text-2xs..6xl`, `--space-0..10`, raios, layout, gradientes, `color-scheme`. **NÃO importado por nada**; worktree .css corrompida (N1).
- `motion-tokens.css/json`: `--motion-level`, `--motion-duration-*`, `--motion-ease-*`, `--motion-stagger-*`, variantes nomeadas, `--motion-orbit-*`; nível `comercial` opt-in; reduced-motion zera durações. **NÃO importado**; espelha `src/lib/motion.ts`.

## T04 — Cascata real e declarações concorrentes (quem vence)

### 4.1 Ordem de import efetiva (HEAD)

```
main.tsx:11  globals.css          → @import tailwindcss + :root/.dark + @theme + layers + policing
main.tsx:12  official-identity.css → @import birthhub360.css + characters.css, depois adaptadores
(nada mais)                        → index.css/luxury-tokens/design-v2/motion-v2/aurora-glass AUSENTES
```

Em `integracao/identidade-unificada` e `feat/pend140`: `globals → official-identity → aurora-glass` (aurora-glass por último, por design — "carrega depois").

### 4.2 Mapa de concorrência por token/declaração

| Token/declaração | Definições em camadas | Quem vence em runtime (HEAD) |
|---|---|---|
| `--bg/--surface/--ink/--line/--brand/--on-brand/--focus-ring/--font-brand-*` etc. | globals `:root`+`.dark` (literais) → `@theme` `--color-*` → official-identity adaptadores → birthhub360 light/dark | **official-identity adaptadores** (seletor `:root,html.light,html.dark,[data-theme]` + ordem posterior) apontando para `--color-*` de birthhub360.css, que por sua vez resolve por `html.light`/`[data-theme=light]`/`html.dark` |
| `--color-brand`, `--color-gold`, `--color-neon-*`, `--color-white/snow` | `@theme` globals (hex/var) → official-identity L242-262 | **official-identity** (ordem posterior, mesma especificidade `:root`) |
| `--color-gold` | globals `@theme` L749 `#ffc107` → L856 `var(--brand)` (mesmo bloco, segunda vence) → official-identity `var(--color-heading-gold)` | official-identity → `--color-heading-gold` (=#FFC107 dark / #D97706 light) |
| `--color-red-violet` / `--red-violet` / `--iris` | 3 valores distintos (§3.1 obs.) | official-identity: `--color-red-violet`→heading-iris (#8B7DFF), `--red-violet`→heading-iris, `--iris`→heading-iris; `@theme --color-iris: var(--iris)` resolve em cascata |
| Tema ativo | `ThemeContext.tsx:37-41` toggla classes `.light`/`.dark` no `<html>`; `Landing360.tsx:1066` seta `data-theme={theme}` | birthhub360.css cobre `html.light`/`[data-theme=light]`/`html.dark`/`[data-theme=dark]`; globals cobre `.dark` (classe, qualquer nível) |
| Títulos/subtítulos | globals policing não-layered `html body :is(...)` (L1882-1989) vs official-identity `.bh-platform-card`/`[data-page-accent]` rules | **globals policing vence** para headings genéricos (prefixo `html body`, não-layered, documentado L1866-1879); dentro de `.bh-platform-card`/`[data-page-accent]`, official-identity dá cor `--ink`/`--card-accent` — convivência intencional |
| `.bh-platform-card` | globals/official-identity (vidro sólido) → aurora-glass (vidro fosco, quando presente) | aurora-glass (último import, proposital) |
| `--duration-*`/`--ease-*` (motion) | globals `:root` L390-399 → aurora-glass v3.2 ponte L6 (`--duration-fast: var(--dur-fast)` etc., na branch integracao) | aurora-glass v3.2 redefine para 160/240ms quando carregado — **valores mudam** (150→160ms fast, 250→240ms normal) |
| `.motion-v2-*` | motion-v2.css (mortos) | sem efeito — arquivo não importado |
| `.lux-*` | luxury-tokens.css (órfão) | **sem efeito no HEAD** — classes renderizam sem estilo |
| `.text-[#hex]` arbitrários em light | Tailwind utilities → official-identity L267-315 remaps AA | official-identity vence em light para os 5 hex mapeados |

### 4.3 Achados novos (além de D1–D7 do AU-O01)

- **N1 — Worktree corrompida:** `identidade-visual/v2/03-design-system/tokens/birthhub360-v2.css` na worktree tem **14.212 bytes, 100% NUL** (`python` scan: first nonzero = -1). O blob no HEAD é íntegro (13.900 bytes, conteúdo real verificado via `git show`). `.json` irmão íntegro. **Hipótese:** corrupção de checkout/sparse file local, não do repositório — recomendo `git status`/`git diff` no arquivo e restaurar via checkout pela Tess (EU NÃO executei — modo LEITURA). Impacto: qualquer ferramenta que leia a worktree vê arquivo vazio.
- **N2 — Dependência frágil `--coolors-*`:** `globals.css:291-303` (`:root`) referencia `var(--coolors-yellow/orange/pink/purple/blue)` para `--nav-c-*`/`--accent-*`/`--pulse`, mas `--coolors-*` só é definido em `.dark` (L592-596). No light, essas variáveis só existem porque `official-identity.css:56-60` as define globalmente. Se official-identity deixar de carregar, `--nav-c-*`/`--accent-*`/`--pulse` ficam **inválidos** no light (propriedades unset). Acoplamento cross-file não documentado no globals.
- **N3 — design-v2/motion-v2 são CSS morto em TODAS as branches verificadas:** nenhum entrypoint os importa (pend140 e integracao); na integracao, motion-v2 se auto-declara morto e ui/v2 migrou para tokens oficiais. O risco D1 (dupla `@theme`) é **latente**, não ativo.
- **N4 — luxury-tokens órfão com consumidor alcançável:** `LuxuryLandingPage` é lazy-importada por `Landing360.tsx:40-41` e renderizada com `?mode=luxury`/`?view=luxury` (L1022-1032) e por `Landing360Impeccable.tsx:54-55`. As 7 classes `lux-*` usadas (14 ocorrências) **não têm CSS carregado no HEAD** → a landing luxury provavelmente renderiza desestilizada. **NÃO VERIFICADO em runtime** (sem build). Além disso `LuxuryLandingPage.tsx:24-26` força `documentElement.classList.add('dark')` sem remover depois — efeito colateral de tema.
- **N5 — Doc drift no aurora-glass.css:** cabeçalho (v3.1 e v3.2) afirma import via `index.css`, que é órfão; import real é `main.tsx:13` (branches). Comentário enganoso para futuros agentes.
- **N6 — Ponte de motion divergente:** aurora-glass v3.2 (integracao) redefine `--duration-fast/normal` para valores diferentes dos do globals (160/240ms vs 150/250ms) quando carregado — duas escalas de motion coexistem; `motion-tokens.css` V2 propõe uma terceira (`--motion-duration-*`). Três sistemas de motion tokens documentados, um ativo.
- **N7 — `--color-gold` triplo:** globals `@theme` define duas vezes (L749, L856) + official-identity L248 — valor final = `--color-heading-gold` (#FFC107 dark / #D97706 light). O literal `#ffc107` do @theme é dead code efetivo.
- **N8 — "Íris/red-violet" com 3 hex:** `#8b5cf6` (`:root --red-violet`, `--accent-violet` dark), `#ff2d9b` (`@theme --color-red-violet`), `#8B7DFF` (canônico `--color-heading-iris`, FONTE-DE-VERDADE). Confirma e detalha D3 do AU-O01.

## T05 — Consumidores e classes arbitrárias (amostragens com contagens)

Método: `grep -rEn/-rln` sobre `src/**/*.{ts,tsx}` (classes em JSX). Contagens são **ocorrências** (podem repetir por linha), não arquivos únicos, salvo indicação.

| Padrão | Ocorrências | Arquivos | Exemplos arquivo:linha |
|---|---|---|---|
| `text-white` | ~504 | dezenas | difuso; remapeado em headings/subtítulos pelo policing (globals L1900-1989) e em light por aurora-glass v3.1 `[data-page-accent]` (branch) |
| `bg-white` | ~434 | dezenas | `official-identity.css:317-319` remapeia `.bg-white`→`--color-surface` só dentro de `[data-page-accent]` |
| Arbitrário `[var(--…)]` | ~1.035 ocorrências | **39 arquivos** | `src/features/calendar/components/PublicBookingPage.tsx:237-362` (×5/linha), `src/features/market-intelligence/components/LdrAccountIntelligence.tsx:237,436`, `src/components/layout/ThemeToggle.tsx:11`, `src/features/companies/components/CompanyList.tsx:539` |
| Arbitrário `[#[hex]]` | **66 arquivos** | 66 | `src/components/ui/BentoShowcase.tsx:15,36,63,99,135` (`border-[#00D4FF/#FF2D9B/#D4F434/#FFC107]`), `src/components/ui/Glow.tsx:15-19` (`from-[#00D4FF/#D4F434/#FF2D9B/#F59E0B]`), `src/features/landing/pages/Landing360.tsx:2495-2981` (`text/bg/from/shadow-[#00D4FF]`), `src/features/analytics/components/CohortAnalysis.tsx:78` (`bg-[#8B7DFF]`), `src/features/prospecting/components/prospecting-hub/OcrCapturePanel.tsx:342` (`bg-[#F8F9FF]`) |
| `style={{…#…}}` inline hex | **0** | 0 | nenhum hex inline via `style` encontrado — disciplina boa |
| `lux-*` | 14 | 7 (todos `src/features/landing/luxury/components/`) | `Act1Hero.tsx:43,63,72`; `Act6PrivatePortal.tsx:84,91,240`; `LuxuryHeaderHUD.tsx:123` |
| `bh-*` (todas) | ~256 | dezenas | `bh-platform-card` 69 ocorrências; `bh-landing-card` 3 |
| `vancouver-*` | 12 | poucos | classes definidas em globals L1667-1864 |
| `badge-coolors`/`neon-title`/`neon-gradient-title`/`grad-text`/`glow-text`/`balloon-*` | **0** | 0 | **utilities mortas** em globals L402-571, 1126-1182 e official-identity L385-444 |
| `aurora-*`/`icon-3d`/`text-neon-*`/`motion-v2` | **0** | 0 | classes do aurora-glass/motion-v2 sem consumidores no HEAD |
| `data-page-accent` | 1 arquivo-setter | `data-page-accent` usado como escopo de remaps (official-identity, aurora-glass) | `grep -l` → 1 arquivo tsx (provável MainLayout/shell) |

**Leitura:** o sistema de tokens é amplamente adotado via utilities `bg-brand/text-ink` etc., mas há uma camada legada sistêmica de (a) hex arbitrário `[#[hex]]` — 66 arquivos, e (b) `text-white/bg-white` — ~900 ocorrências combinadas — que os remaps de `official-identity.css`/policing só cobrem parcialmente (light theme, headings, `[data-page-accent]`). O restante depende de overrides pontuais ou renderiza branco sobre superfície clara (risco AA já mitigado ad-hoc em vários pontos do globals — ver comentários L311-368, L615-701).

## T06 — Mapa de migração proposto (legado → token; PROPOSTA, não implementar)

Convenção: "→" = token canônico de destino. Nenhuma alteração proposta é aplicada nesta fase.

### 6.1 `luxury-tokens.css` → canônicos

| Legado `--lux-*` | Destino proposto |
|---|---|
| `--lux-obsidian:#0d0d0d` | `--color-background` (dark) / `--palette-neon-black` |
| `--lux-titanium:#14141a`, `--lux-surface-elevated:#1c1c24`, `--lux-surface-floating:#252532` | `--color-surface`, `--color-surface-elevated`, `--palette-surface3` |
| `--lux-neon-blue/gold/pink` | `--color-heading-cyan/gold/pink` (ou `--brand/--brand-2`) |
| `--lux-neon-iris:#8b7dff` | `--color-heading-iris` (#8B7DFF — coincide com canônico) |
| `--lux-neon-lime:#22c55e` | `--color-success`/`--color-heading-success` |
| `--lux-neon-danger:#ef4444` | `--color-danger`/`--color-heading-danger` |
| `--lux-gold-soft/light/deep` (#d4af37/#ebd689/#9c7a22) | **sem equivalente canônico** — proposta: derivar de `--color-heading-gold` via color-mix ou registrar como paleta estendida |
| `--lux-snow/ink-*` | `--color-text-primary/secondary/muted`, `--neon-text` |
| `--lux-font-mono` (JetBrains Mono primeiro) | `--font-data`/`--font-brand-mono` (IBM Plex Mono — divergência D5) |
| `--lux-grad-titles/cta` | `--grad-brand`/`--grad-cta` (mesmos valores) |
| `--lux-grad-orbit` (conic 7 stops) | `--grad-orbit` canônico (4 stops) — **diverge**; decidir |
| `--lux-r-*` | `--radius-*` (`--lux-r-lg:16px`→`--radius-card`, `--lux-r-pill`→`--radius-pill`) |
| `--lux-duration-*/ease-*` | `--duration-*`/`--ease-*` do globals (ou `--dur-*` se adotar ponte v3.2) |
| `.lux-headline-*`, `.lux-hud-tag`, `.lux-card-frosted`, `.lux-btn-*` | candidatas a `.type-*`/`.aurora-*` do v3.2 ou utilitários `@theme` equivalentes |

**Decisão prévia necessária:** reativar `luxury-tokens.css` (import em main.tsx) **ou** migrar as 14 classes `lux-*` para tokens/classes canônicas e aposentar o arquivo — os componentes luxury já são standalone dark (`bg-[#0D0D0D]` hardcoded no wrapper, `LuxuryLandingPage.tsx:18`).

### 6.2 `design-v2.css` → canônicos (se um dia for reativado)

| Legado | Destino |
|---|---|
| `--navy-900:#0a0f1e` / `--navy-800:#0f172a` | `--color-background`/`--color-surface` (dark) — navy ≠ obsidian #0D0D0D; **conflito de marca** a decidir |
| `--gold-500:#d97706` etc. | `--color-heading-gold`/`--light-gold` (#D97706 já é o light-gold canônico) |
| `--offwhite-*` | escala clara de superfícies — mapear para `--surface-2/--surface-subtle` ou escala `--text-*` invertida |
| `--v2-bg/fg/card-*/muted-fg/border-*` | `--color-background/foreground/card/muted-foreground/border*` — **colidem com os aliases shadcn do globals `@theme`** (L782-786); fundir, não duplicar |
| `@theme` inteiro do design-v2 | **proibido coexistir** (ADR D1) — tokens v2 devem virar `:root` vars ou ser descartados |
| `.z-dropdown..z-toast` | utilitários z-index — candidatos a `@theme --z-*` ou permanência como utils manuais |

**Recomendação (alinhada à evidência):** arquivo é CSS morto documentado na branch de integração; proposta = **não importar nunca** e remover na integração, salvo decisão humana de resgatar a paleta navy/gold (que conflita com Neon C02 fixada na FONTE-DE-VERDADE).

### 6.3 `motion-v2.css` → canônicos

| Legado | Destino |
|---|---|
| `.motion-v2-interactive` transitions | tokens `--duration-fast/normal/instant` + `--ease-standard` (já é o que faz em pend140); na integracao já usa `--dur-*` |
| `.motion-v2-spinner`/`motion-v2-spin` | `--animate-spin-slow` ou keyframe próprio em globals |
| guarda reduced-motion | redundante com globals L1582-1598 (cobre tudo) — manter só se arquivo sobreviver |

### 6.4 `aurora-glass.css` → canônicos

| Legado | Destino |
|---|---|
| `--glass-*/--depth-*/--halo-*` | já 100% derivados de `var(--surface/--line/--brand/--ink)` — **manter como camada de receita** (confirma ADR §3.6) |
| `--motion-fast/base/slow` (160/240/360ms) | unificar com `--dur-*` da v3.2 ou `--duration-*` do globals — **três escalas hoje** (N6) |
| `--ease-spring-soft` (cubic-bezier elástico) | atrito com "easing spring banned" (TOKEN-AUDIT.md:65) — decisão humana (D6) |
| `.icon-3d*`, `.aurora-*`, `.bh-module-*/.bh-topbar` overrides | receita de componente — fora do escopo tokens; preservação v3.1/v3.2 é de AU-O01-S03 |
| v3.2 `--type-*` + `.type-*`, `--neon-*-100..400` | **já canônicos** (color-mix sobre heading tokens) — modelo a seguir para futuras receitas |

### 6.5 Arbitrários `[#[hex]]` → tokens (amostra dos 66 arquivos)

| Hex arbitrário | Token destino |
|---|---|
| `#00D4FF` / `#00d4ff` | `--color-heading-cyan` / `text-brand` / `bg-brand` |
| `#FF2D9B` / `#ff2d9b` | `--color-heading-pink` / `--brand-2` |
| `#FFC107` / `#f59e0b`-family | `--color-heading-gold` / `--light-gold` |
| `#8B7DFF` / `#8b7dff` | `--color-heading-iris` |
| `#F8F9FF` | `--color-text-primary` / `--neon-white` |
| `#0D0D0D` | `--color-background` (dark) / `--palette-neon-black` |
| `#14141A` | `--color-surface` (dark) / `--palette-neon-card` |
| `#D4F434` (neon-lime) | `--neon-lime` (globals L222) — fora da Neon C02; tratar como extensão legada (D7) |

Nota: `official-identity.css:267-315` já remapeia 5 desses hex em light — a migração definitiva elimina a necessidade desses remaps.

### 6.6 Utilities mortas (candidatas a remoção — PROPOSTA)

Sem consumidores em `src/**/*.tsx` (HEAD): `.badge-coolors-*` (globals L417-445 + official-identity L385-444 — **definidas duas vezes**), `.text-gradient-coolors*`, `.glow-coolors-*`, `.neon-title-*`, `.neon-gradient-title`, `.neon-btn-cta`/`.btn-cta-neon`, `.grad-text`, `.glow-text`, `.balloon-item`/`balloon-explode`, `.text-gradient-brand` (globals L1457 + official-identity L368 — duplicada). `.vancouver-*` tem 12 usos — manter. `.bh-*` tem ~256 usos — manter.

## T07 — Validação

### 7.1 Evidências (arquivo:linha) — principais

- Import chain HEAD: `src/main.tsx:11-12`; `src/index.css:1-2`; ausência de referências a index.css/design-v2/motion-v2/aurora-glass/luxury-tokens em `src/**` (grep).
- globals.css: `@import "tailwindcss"` L5; `@font-face` ×14 L13-198; `:root` L200-400; `.dark` L572-719; `@theme` L721-1072; `@layer base` L1073-1401; `@layer components` L1402-1439; `@layer utilities` L1441-1572; `@custom-variant dark` L1574; reduced-motion L1582-1598; não-layered L1600-1990.
- official-identity.css: `@import` L1-2; adaptadores L6-61; light L67-84; segundo bloco `--color-*` L242-262; remaps arbitrary L267-315; piso AA L488-520.
- luxury-tokens.css: tokens L14-116; classes L123-331; órfão (index.css:2 único importador).
- design-v2.css/motion-v2.css/aurora-glass.css: `git ls-tree` das 3 branches; `git show` conteúdo; `git grep` de imports nas branches.
- Consumidores: contagens §T05; `Landing360.tsx:40-41,1022-1032`; `Landing360Impeccable.tsx:54-55`; `LuxuryLandingPage.tsx:18,24-26`.
- Theme: `ThemeContext.tsx:37-41`; `Landing360.tsx:1066`.
- Corrupção N1: `python` byte-scan da worktree (100% NUL) vs `git show HEAD:` (íntegro).
- aurora-glass v3.2: `git show integracao/identidade-unificada:src/styles/aurora-glass.css` (715 linhas, L3/L4 ~L486-660, ponte L6 ~L680-715).

### 7.2 Cobertura

- ✅ Os 6 CSS do escopo inventariados (3 no HEAD + 3 em branches, em 3 branches distintas).
- ✅ Camadas, seletores, tokens `@theme`, variáveis `:root`/`.dark`, ordem de import, especificidade e quem vence — mapeados.
- ✅ Consumidores e arbitrários amostrados com contagens e exemplos.
- ✅ Mapa de migração por arquivo/token proposto (sem implementar).
- ⚠️ `agente/30-aurora-glass-v32:src/styles/aurora-glass.css` — presença confirmada, **conteúdo/versão NÃO VERIFICADO** (provável fonte da v3.2).
- ⚠️ Contagens de classes são aproximadas (ocorrências regex; classes montadas dinamicamente podem escapar).

### 7.3 Riscos

- **R1 — Arquivo corrompido na worktree (N1):** se a worktree for usada para build, `birthhub360-v2.css` importa como vazio — como nada o importa, impacto atual é nulo, mas é evidência de possível corrupção maior (NÃO VERIFICADO escopo).
- **R2 — luxury-tokens órfão:** landing `?mode=luxury` provavelmente visualmente quebrada no HEAD — impacto de produto, não de build.
- **R3 — Três sistemas de motion tokens** (globals `--duration-*`, aurora-glass v3.2 `--dur-*` + aliases, motion-tokens V2 `--motion-*`) — consolidação pendente de decisão.
- **R4 — Dependência `--coolors-*` cross-file (N2):** quebra silenciosa se official-identity for removida/reordenada.
- **R5 — Divergência ownership `src/styles/**` (33 vs "Agente 03")** — pendente do 00 desde AU-O01; afeta quem executa migrações futuras.
- **R6 — Branch de integração não oficializada:** análise cobre pend140 e integracao/identidade-unificada; se a base for outra, achados sobre v3.2/estado dos arquivos podem mudar.

### 7.4 Limitações / NÃO VERIFICADO

- Nenhum build, typecheck, lint ou teste executado (modo LEITURA proíbe jobs com estado). Conformidade WCAG e renderização **não verificadas em runtime**.
- `git` lento (~1-3 min/comando) — todos os comandos git foram read-only (`status`, `log`, `ls-tree`, `show`, `grep`, `diff`).
- Contagem de `@font-face`: 14 blocos contados por grep de `@font-face` (Silas já havia registrado 14 no parecer AU-O01 — consistente).
- Não auditei o conteúdo interno de `characters.css` além do cabeçalho/paletas `--char-*` (473 linhas).
- Worktree suja de outras missões não auditada (fora de escopo e proibido tocar).

## T08 — Handoff

Ver `.agents/handoffs/AU-O02-S01-celia.md`.
