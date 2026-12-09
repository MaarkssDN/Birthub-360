# 07 — DE-PARA DE TOKENS (legado → identidade unificada L1–L6)

**Missão ONDA-006-T01 · Agente 33-Célia** · 2026-11-28
Status: documento de referência da fundação de tokens (Etapa 02).
Base: `docs/design/identidade-unificada/02-ARQUITETURA-IDENTIDADE-E-TOKENS.md` §2–§8.

Este documento é o mapa oficial de migração: para cada token/utilitário
legado, indica o token canônico de destino (camada L1–L6) e onde ele vive.
**Nenhum valor abaixo autoriza edição fora do escopo de tokens** — a
aplicação em features é Etapa 06.

---

## 1. Arquitetura de camadas → arquivos

| Camada | Conteúdo | Arquivo(s) |
|---|---|---|
| **L1** Paleta oficial IMUTÁVEL | Neon `#00D4FF #FF2D9B #FFC107 #8B7DFF`, superfícies `#0D0D0D/#14141A/#F4F7FB`, semânticos `#22C55E/#FFC107/#EF4444/#3B82F6`, fontes Sora/Inter/IBM Plex Mono | `identidade-visual/birthhub360/tokens/birthhub360.css` (importado por `official-identity.css`) |
| **L2** Adaptação/aliases | `--bg/--surface*/--ink*/--line*/--brand*/--focus-ring/--neon-*` apontando para L1; overrides de tema claro | `src/styles/official-identity.css` + blocos `:root`/`.dark`/`@theme` de `src/styles/globals.css` |
| **L3** Semântica de interface | `--type-*` (10 tokens) + utilities `.type-*` | `src/styles/aurora-glass.css` §"Tokens semânticos L3/L4" |
| **L4** Componentes | `--neon-{cyan,pink,gold,iris}-{100..400}`, `--glass-*`, `--depth-1..4`, `--icon-3d-*`, `--scrim-*`, `--focus-halo`, `--bp-*`, `--z-*`, `--density-*` | `src/styles/aurora-glass.css` (bloco v3 + seção L3/L4) |
| **L5** Aurora Glass | Taxonomia de 5 níveis de superfície (canvas, navegação, conteúdo, flutuante, destaque) | `src/styles/aurora-glass.css` (classes `.aurora-*`, `.bh-*`) |
| **L6** Motion System | `--dur-*`, `--ease-*`, `--ease-operational/-cinematic`, aliases `--duration-*`/`--motion-*` | `src/styles/aurora-glass.css` §"L6 · MOTION SYSTEM UNIFICADO" |

Gate de enforcement: `npm run verify:design-tokens`
(`scripts/verify-design-tokens.mjs` + `scripts/ci/design-tokens-baseline.json`
— ratchet de hex literais fora de `src/styles`; baseline congelada:
178 arquivos / 3.191 hex legados).

---

## 2. Paleta e cores — DE-PARA

### 2.1 Neon oficial (L1 → aliases L2)

| Legado (globals.css / uso) | Canônico | Observação |
|---|---|---|
| `--neon-blue: #00d4ff` | `--color-heading-cyan` / `--color-interactive-primary` | alias `--brand` |
| `--neon-pink: #ff2d9b` | `--color-heading-pink` | alias `--brand-2` |
| `--neon-gold: #ffc107` | `--color-heading-gold` | alias `--gold`/`--warn` |
| `--neon-white: #f8f9ff` | `--palette-neon-white` / `--color-text-primary` (dark) | nunca texto padrão |
| `--neon-black: #0d0d0d` | `--palette-neon-black` / `--lux-obsidian` | fundo, nunca texto |
| `--neon-text: #70d6ff` | `--color-text-secondary` (`#9EADC8` dark / `#64748B` light) | azul de leitura aposentado como texto |
| `--neon-card-bg/-border` | `--color-surface` / `--color-border-subtle` | — |
| `--neon-lime`, `--neon-lime-hover`, `--lime-glow` | **sem equivalente canônico** | legado fora da paleta Neon — candidatos a remoção na Etapa 03 (verificar consumidores) |
| `--light-pink/blue/gold` | `--color-heading-*` em tema claro (derivações L1 `#D91B7C/#0284C7/#D97706`) | já alinhados ao canônico |
| `--brand`, `--brand-2`, `--iris`, `--orbit-blue`, `--gold`, `--pink`, `--red`, `--warn`, `--ok`, `--info`, `--critical` | todos alias L2 → `--color-*` L1 | `official-identity.css` §aliases |
| `--coolors-{yellow,orange,pink,purple,blue}` | `--color-heading-{gold,pink,iris,blue}` | aliases L2 |
| `--nav-c-*` (8 tons de ícone de nav) | derivam de `--ok/--coolors-*/--ink-2` → L1 | manter; reavaliar na Etapa 03 |
| `--red-violet` | `--color-heading-iris` (`#8B7DFF`) | nome legado ≠ cor |
| `--midnight`, `--obsidian` | `#0D0D0D` canônico | `--color-background` dark |
| `--sunset` | `--color-heading-danger` `#EF4444` | — |
| `--parchment`, `--white/snow` | `--palette-neon-white #F8F9FF` | corrigido em L2 |

### 2.2 Escala Neon translúcido (L4 — NOVO)

| Token | Definição | Uso permitido |
|---|---|---|
| `--neon-{fam}-100` | cor canônica pura (`--color-heading-*`) | **somente fills/bordas** — nunca texto corrido |
| `--neon-{fam}-200` | `color-mix(neon 65%, --ink)` | headings de card |
| `--neon-{fam}-300` | `color-mix(neon 45%, --ink-2)` | subtítulos com tint |
| `--neon-{fam}-400` | `color-mix(neon 30%, --ink-2)` | links/estados sutis |
| `--neon-text-{cyan,pink,gold,iris}` (v3.1) | `color-mix(neon ~80%, --color-text-primary)` | display/neon suave — equivale ao papel "neon-100 texto" |

Famílias: `cyan`, `pink`, `gold`, `iris`. Não existe `neon-solid`
separado: o papel "sólido" é o `-100`/`--color-heading-*` puro.

### 2.3 Superfícies, texto e linhas (L2/L3)

| Legado | Canônico | Observação |
|---|---|---|
| `--bg` | `--color-background` (`#0D0D0D` dark / `#F4F7FB` light) | alias L2 |
| `--surface`, `--surface-2`, `--surface-subtle`, `--surface-elevated`, `--surface-interactive` | `--color-surface*` L1 | alias L2 |
| `--ink` (texto principal) | `--color-text-primary` | dark `#F8F9FF` → topo da escala; corpo usa `--type-body` |
| `--ink-2` | `--color-text-secondary`/`--color-text-muted` | base de `--type-subtitle/body/meta` |
| `--line`, `--line-strong`, `--border-input` | `--color-border-subtle/-strong` + `color-mix` | `--line` decorativo; input ≥3:1 |
| `text-white`, `text-slate-100/200/300` (no shell) | `.type-*` / `--type-*` | remap v3.1 mantido como ponte; substituição por `.type-*` na Etapa 06 |
| `--overlay` | `--scrim-{subtle,default,strong}` (L4) | scrims por nível de profundidade |

---

## 3. Vidro e profundidade (L4/L5)

| Legado | Canônico |
|---|---|
| blur literal `backdrop-filter: blur(Npx)` espalhado | `--glass-blur` (22px conteúdo), `--glass-blur-strong` (32px navegação/flutuante), `blur(14px)` sutil, `blur(28px)` pop |
| `background` translúcido ad hoc | `--glass-tint` / `-strong` / `-subtle` (opacidade por nível: 50–82%) |
| `border` translúcida ad hoc | `--glass-border` / `--glass-border-strong` |
| highlight `inset 0 1px 0` repetido | `--glass-highlight` / `--glass-highlight-dark` |
| `box-shadow` soltas | `--depth-1..4` (sombras frias por nível) |
| halo colorido | `--halo-{cyan,pink,gold,iris}` |
| rgba scrim | `--scrim-{subtle,default,strong}` |

Classes L5: `.aurora-glass`, `.aurora-glass-strong`, `.aurora-glass-subtle`,
`.aurora-glass-pop`, `.aurora-halo-*`, `.aurora-kpi`, `.aurora-skeleton`,
`.aurora-row-hover`, `.aurora-icon-well`, `.bh-app-canvas`,
`.bh-platform-card`, `.bh-module-rail`, `.bh-module-panel`, `.bh-topbar`,
`.bh-landing-card` (canônico em `official-identity.css`).

---

## 4. Tipografia (L3)

| Papel | Token cor | Utility | Família |
|---|---|---|---|
| Título de página | `--type-display` | `.type-display` | Sora (`--font-heading`) |
| Título card/seção | `--type-heading` | `.type-heading` | Sora |
| Subtítulo | `--type-subtitle` | `.type-subtitle` | Inter |
| Corpo | `--type-body` | `.type-body` | Inter — nunca branco puro |
| KPI numérico | `--type-kpi` | `.type-kpi` | IBM Plex Mono + `tabular-nums` |
| Metadados/labels | `--type-meta` | `.type-meta` | IBM Plex Mono, uppercase |
| Links | `--type-link` | `.type-link` | herda + underline-offset |
| Estados ativos | `--type-active` | `.type-active` | cor neon-text + peso 600 |
| Código/dados | `--type-code` | `.type-code` | IBM Plex Mono |

Legado substituído: `text-white` como texto padrão → `--type-body`
(`--ink-2`/`--color-text-secondary`). `#F8F9FF` (`--color-text-primary`)
reservado ao topo da escala (display/hero).

---

## 5. Iconografia 3D (L4)

| Legado | Canônico |
|---|---|
| poço/caixa de ícone ad hoc | `.icon-3d` + `.aurora-icon-well` |
| tamanhos | `--icon-3d-size-{sm,md,lg,xl}` (34/44/56/72px) + `--icon-3d-glyph-*` + `--icon-3d-radius-*` |
| acento | `--icon-3d-accent` + variantes `.icon-3d-{cyan,pink,gold,iris,ok,warn}` |
| estados | `.icon-3d-active`; hover = tilt ±6°/translateY(-2px) |

---

## 6. Foco, breakpoints, densidade, z-index (L4)

| Legado | Canônico |
|---|---|
| `outline`/`box-shadow` de foco espalhados | `--focus-ring` (L1/L2) + `--focus-halo` (L4); `:focus-visible` global |
| media queries com px soltos | `--bp-{sm,md,lg,xl}` = 640/768/1024/1280px (espelham Tailwind) |
| densidade | `--density-compact: 0.85` (token declarado; utilities na Etapa 03) |
| z-index soltos (`.z-*` 1000–1080 em design-v2.css) | `--z-{base,sticky,overlay,modal,toast}` — **divergência pendente**: reconciliar escala `.z-*` na Etapa 03 |

---

## 7. Motion (L6)

| Legado | Canônico |
|---|---|
| `--duration-{instant,fast,normal,slow,slowest}` (globals.css) | aliases → `--dur-{instant,fast,base,slow,slowest}` (100/160/240/360/500ms) |
| `--ease-{standard,enter,exit,emphasized}` | aliases → `--ease-*` canônicos; `--ease-out-expo` = `cubic-bezier(.16,1,.3,1)` |
| `--motion-{fast,base,slow}` (aurora v3) | aliases → `--dur-*` |
| `motion-v2.css`/`motion-v2.ts` (não importados) | fusão pendente — Etapa 03 (L6 é a fonte única) |
| duração/easing literal novo | **proibido** — usar `--dur-*`/`--ease-*` |

Dois níveis: Operacional (`--ease-operational`, ≤360ms) para o app
autenticado; Comercial (`--dur-cinematic` 1200ms, `--ease-cinematic`)
somente landing/auth/onboarding.

---

## 8. Design V2 (fonte concorrente — destino)

`src/styles/design-v2.css` (não importado) define paleta paralela
`--navy-*`, `--gold-*` (escala `#b45309…#fef3c7`), `--offwhite-*`,
`--v2-*`, `--color-navy/gold/offwhite/success/warning/danger/info-*` e
`.z-*` 1000–1080. **Destino (doc 02 §2):** fundir ou aposentar na Etapa 03 —
tokens úteis migram para L3/L4; nunca fonte paralela de paleta.
Os hex `--v2-*`/`--navy-*`/`--offwhite-*` **não são paleta Neon** e não
devem ser adotados como canônicos sem decisão (ver `06-DECISOES-PENDENTES.md`).

---

## 9. Pendências registradas (não bloqueiam a fundação)

1. `--neon-lime*`/`--lime-glow` sem equivalente canônico — verificar
   consumidores antes de remover (Etapa 03).
2. Divergência de escala z-index (`--z-*` L4 × `.z-*` design-v2) — Etapa 03.
3. `design-v2.css`/`motion-v2.css`/`motion-v2.ts` aguardam fusão (Etapa 03).
4. Baseline do gate congelada em 3.191 hex legados — redução progressiva
   nas Etapas 05/06 via `--write-baseline` somente após saneamento.
5. Revalidação WCAG dos pares `--type-*` sobre vidro translúcido fica para
   a tela piloto (Etapa 04); auditoria sobre fundos sólidos já registrada
   no handoff (18/18 PASS).
