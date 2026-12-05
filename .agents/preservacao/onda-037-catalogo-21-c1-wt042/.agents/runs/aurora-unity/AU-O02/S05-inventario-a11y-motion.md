# AU-O02 · S05 — Inventário Acessibilidade & Motion (34 — Ari)

- **Missão:** B360-MISSAO-AURORA-UNITY-001 · slot AU-O02-S05
- **Agente:** 34 — Ari (Acessibilidade WCAG 2.2 AA)
- **Modo:** LEITURA (somente pesquisa/relatório; nenhuma alteração de código, Git ou estado)
- **Checkout:** `onda-037-catalogo-21-c1` @ `4a0c45071a92fa4abe3e960ae00a64c83369c59a`
- **Data:** 2026-12-04
- **Legenda:** **[FATO]** = verificado em arquivo/commit; **[HIPÓTESE]** = inferência não executada; **[NÃO VERIFICADO]** = exige runtime/teste manual.

---

## 1. Escopo auditado

WCAG 2.2 AA — contraste textual/não textual, composições de transparência/gradiente nos dois temas, navegação por teclado, `forced-colors`, `prefers-reduced-motion`, cobertura axe-core e limitações manuais. Complementa (não substitui) o trabalho de AU-O01 (decisões documentais).

## 2. Estado atual do escopo no HEAD auditado

### 2.1 Infraestrutura axe-core

| Item | Evidência | Status |
|---|---|---|
| Dependência `@axe-core/playwright` | `package.json:305` → `^4.13.0` | [FATO] |
| Spec E2E axe | `tests/e2e/accessibility.spec.ts` (375 linhas, ~34 testes) | [FATO] |
| Gate de severidade | `BLOCKING_IMPACTS = ['critical','serious']` (linha 13); falha só nesses; demais anexados como `axe-results` JSON | [FATO] |
| Cobertura de rotas | Login, welcome, dashboard, CRM, workspace, settings, market-intelligence, cadence, prospect, crm360, mesa, intelligence, companies, contacts, activities, chatbook, roleplay, qualification_matrix, objections_matrix, topic_training, bitrix, reports, integrations, knowledge, analytics, winloss, propostas, commercial_intelligence, calendar, notifications, automations, usage, team, editor | [FATO] |
| Execução no CI | `npm run test:e2e` em `.github/workflows/ci.yml:365` e `playwright-ci.yml:101` | [FATO] |
| Falsos positivos tratados | `waitForAnimationsToSettle` (Web Animations API), `waitForCardsEntrance` (`.bh-platform-card` opacity/filter), buffer fixo 1s, `test.use({ reducedMotion: 'reduce' })` | [FATO] |
| eslint-plugin-jsx-a11y | presente em `package.json:349` (`^6.10.2`); `.eslintrc.js` é stub — **configuração real de regras a11y não localizada** | [FATO parcial — config de lint a11y efetiva: NÃO VERIFICADO] |

### 2.2 Foco visível e teclado

| Item | Evidência | Status |
|---|---|---|
| Anel de foco global | `src/index.css:5-8` — `:focus-visible { outline: 2px solid var(--ring, #0ea5e9); outline-offset: 2px }` | [FATO] |
| Baseline em @layer | `src/styles/globals.css:1250-1253` — `outline: 2px solid var(--focus-ring)` | [FATO] |
| Tokens de foco | `--focus-ring: var(--brand-text)` no claro (`globals.css:256`), `var(--brand)` no escuro (`:674-675`); comentários documentam calibração ≥3:1 (A03-P1-01) | [FATO] |
| Foco reforçado em glass | `globals.css:1357` (`.bh-focus`), `1497` (`.bh-state-focus`), `official-identity.css:200` (`.bh-official-control:focus-visible`), `luxury-tokens.css:261` (`.lux-focus-ring`) | [FATO] |
| Focus trap em dialogs | `src/components/ui/Dialog.tsx` usa `@radix-ui/react-dialog` (focus trap, Escape, ARIA nativos); verificado por `tests/unit/components/ui/v2.a11y.test.tsx` e `Modal.a11y.test.tsx` | [FATO] |
| Skip link (WCAG 2.4.1) | **AUSENTE no HEAD**: `src/components/a11y/` não existe; `MainLayout.tsx:68` `<main>` sem `id="main-content"`. Implementação existe em branches históricas (`bd83277f0a`, `46431637b6`, `7a3e497712`) mas **não está neste checkout** | [FATO] — regressão de integração a confirmar contra `origin/main` |
| Navegação por teclado em kanban | `crm-kanban.spec.ts` cobre drag por teclado (citado em `tests/AGENTS.md`) | [FATO] |
| Live regions | `aria-live`/`role="status"`/`role="alert"` presentes em ~15+ arquivos (`Toaster.tsx`, `OfflineBanner.tsx`, `SyncIndicator.tsx`, `EmptyState.tsx`, `ErrorBoundary.tsx`, `BlockedState.tsx`, `Alert.tsx` etc.) | [FATO] |

### 2.3 Reduced motion

| Item | Evidência | Status |
|---|---|---|
| CSS global | `globals.css:1582` — `@media (prefers-reduced-motion: reduce)` zera `animation-duration/transition-duration` (0.01ms !important), `animation-iteration-count`, `scroll-behavior` | [FATO] |
| Segunda guarda | `globals.css:1661` — `.bh-orbit-ring { animation: none }` | [FATO] |
| Framer Motion | `MotionConfig reducedMotion="user"` em `src/App.tsx:70` (envolve toda a árvore de rotas), `src/components/motion/MotionWrapper.tsx:13`, `src/features/voice-hub/pages/LandingInnovative.tsx:698` | [FATO] |
| Tokens CSS de motion (v2) | `--motion-fast/base` referenciados por `aurora-glass.css` (branch `agente/30-aurora-glass-v32`) | [FATO em branch — NÃO está no HEAD] |
| Limitação conhecida | `reducedMotion="user"` torna "unsafe" instantâneas mas **opacity é "safe"** — fades continuam (documentado em `accessibility.spec.ts:16-29`, falso positivo mitigado por espera, não por eliminação) | [FATO] |
| `motion-v2.css` / `design-v2.css` | **NÃO existem no HEAD** (`git ls-files` vazio; `src/styles/` tem só globals/luxury-tokens/official-identity). Existem em branches (`agente/35-mia-motion-v2`, `agente/30-aurora-glass-v32`, commits `46431637b6`, `7a3e497712`) | [FATO] |

### 2.4 Forced colors / transparência

| Item | Evidência | Status |
|---|---|---|
| `@media (forced-colors: ...)` | **ZERO ocorrências** em `src/` (grep em todos os CSS) | [FATO] |
| `prefers-contrast` / `prefers-reduced-transparency` | Zero no HEAD. **Presente na branch Aurora Glass**: `aurora-glass.css:688` — `@media (prefers-reduced-transparency: reduce), (prefers-contrast: more)` colapsa `.aurora-glass*`, `.bh-platform-card`, `.bh-module-rail/panel`, `.bh-topbar` para `background: var(--surface)` sem blur | [FATO em branch — NÃO está no HEAD] |
| Glass/transparência no HEAD | `.glass-panel` (`globals.css:~1264`), `.bh-glass` (~1637), `.vancouver-card/glass` (1826-1864) usam `color-mix(... transparent)` + `backdrop-filter` **sem fallback para forced-colors/reduced-transparency** | [FATO] |

### 2.5 Títulos neon (regra superada — impacto a11y)

`globals.css:1882-1990` (fora de `@layer`, sem `!important`, prefixo `html body`):

- `font-family: var(--font-brand-display)` (Sora) imposto a **todos** `h1–h6`, `[role="heading"]`, `.font-display`, `[class*="title"]`, `[class*="Title"]` — inclusive dentro de cards e formulários.
- Sobrescreve `color` de utilitários `.text-white/.text-black/.text-ink/.text-slate-900/...` para `var(--title-color-default)`.
- Variações autorizadas: `.neon-title-gold/.text-gold` → `--title-color-gold`; `.neon-title-pink/.text-pink` → pink; `.neon-title-blue/.text-neon-blue` → cyan.
- Subtítulos (`[class*="subtitle"]`, `[data-slot="description"]`, `header p`, `hN + p`) forçados a `--subtitle-color-default`.

**Impacto a11y [HIPÓTESE, parcialmente calculado na §3]:** no tema **claro** os `--title-color-*` já são tons escurecidos (`#0369a1/#d91b7c/#b45309`) — passam AA. No tema **escuro** são neon crus (`#00d4ff/#ff2d9b/#ffc107`) — passam como texto grande (≥18.66px bold / ≥24px) pois WCAG 1.4.3 exige só 3:1 para large text; **falham se usados em tamanho normal**. A regra não distingue tamanho → risco real depende do uso; axe-core mede o caso concreto em runtime.

### 2.8 Trabalhos equivalentes / anteriores (não duplicar)

| Fonte | Conteúdo | Status |
|---|---|---|
| `.agents/runs/34-ari-acessibilidade-v2.md` (ONDA-DESIGN-PREMIUM, branch `agente/34-ari-acessibilidade-v2`) | Badge span, Button type default, Input aria-invalid, Dialog Radix verificado, `tests/unit/components/ui/v2.a11y.test.tsx` (7 testes) | [FATO — em branch, verificar merge em origin/main] |
| `D:\PRESERVACAO\...\ONDA-010\RELATORIO-CONSOLIDADO-ONDA-010.md` | T02 (login/auth WCAG) e T07 (sweep axe via CI run 46196444714): **136 passed / 27 failed**, violações `color-contrast` ×13 + `list`/`listitem` ×7 na landing (`#0369a1` sobre navy, 3.0–3.21:1) | [FATO — evidência externa ao repo; relatórios T02/T07 no mesmo diretório] |
| `.agents/handoffs/onda-3/34-para-30-skiplink-adocao-layout.md` + `squad-30/30-para-00-skiplink-wcag241.md` | SkipLink implementado e mergeado em `origin/main` segundo o handoff — **mas ausente neste checkout** → verificar se `onda-037-catalogo-21-c1` divergiu de main ou se houve remoção | [FATO do handoff; divergência: NÃO VERIFICADO contra origin/main] |
| `.agents/handoffs/03-para-00-auditoria-visual-a11y-*.md`, `24-revisao-delta-release-gate-e2e-a11y-20261114.md` | Auditorias a11y anteriores | [FATO — referência] |
| `35-mia-motion-v2` | Sistema motion v2 com `useMotionV2()` = flag + reduced motion; handoff explícito para Ari validar | [FATO — em branch] |

## 3. T04 — Contraste composto calculado (fórmula WCAG de luminância relativa)

> Todos os valores abaixo são **CÁLCULOS** via fórmula WCAG 2.x (luminância relativa, razão (L1+0.05)/(L2+0.05)) sobre hex/token declarados — **não são medições em runtime**. Composições translúcidas (`color-mix`, `bg-*/NN`) foram aproximadas por alpha-blending simples onde indicado. Medição real via axe/`getComputedStyle` é trabalho de Fase 1+.

### 3.1 Neon C02 como cor de texto

| Par (texto × fundo) | Razão calculada | AA normal (4.5:1) | AA large text (3:1) | Não textual (3:1) |
|---|---|---|---|---|
| `#00D4FF` × `#0D0D0D` (dark bg) | **10.98:1** | ✅ | ✅ | ✅ |
| `#00D4FF` × `#14141A` (dark surface) | **10.36:1** | ✅ | ✅ | ✅ |
| `#00D4FF` × `#1F1F28` (surface-elevated) | **9.23:1** | ✅ | ✅ | ✅ |
| `#00D4FF` × `#F4F7FB` (light brandbook bg) | **1.65:1** | ❌ | ❌ | ❌ |
| `#00D4FF` × `#FFFFFF` (light surface) | **1.77:1** | ❌ | ❌ | ❌ |
| `#FF2D9B` × `#0D0D0D` | **5.65:1** | ✅ | ✅ | ✅ |
| `#FF2D9B` × `#14141A` | **5.33:1** | ✅ | ✅ | ✅ |
| `#FF2D9B` × `#F4F7FB` | **3.20:1** | ❌ texto | ✅ large | ✅ |
| `#FF2D9B` × `#FFFFFF` | **3.44:1** | ❌ texto | ✅ large | ✅ |
| `#FFC107` × `#0D0D0D` | **11.92:1** | ✅ | ✅ | ✅ |
| `#FFC107` × `#14141A` | **11.25:1** | ✅ | ✅ | ✅ |
| `#FFC107` × `#F4F7FB` | **1.52:1** | ❌ | ❌ | ❌ |
| `#FFC107` × `#FFFFFF` | **1.63:1** | ❌ | ❌ | ❌ |
| `#8B7DFF` × `#0D0D0D` | **5.99:1** | ✅ | ✅ | ✅ |
| `#8B7DFF` × `#14141A` | **5.66:1** | ✅ | ✅ | ✅ |
| `#8B7DFF` × `#F4F7FB` | **3.02:1** | ❌ texto | ✅ large | ✅ |
| `#8B7DFF` × `#FFFFFF` | **3.24:1** | ❌ texto | ✅ large | ✅ |
| `#70D6FF` (ink dark / subtitle) × `#0D0D0D` | **11.80:1** | ✅ | ✅ | ✅ |
| `#70D6FF` × `#14141A` / `#1F1F28` | **11.14 / 9.92:1** | ✅ | ✅ | ✅ |
| `#70D6FF` × `#F4F7FB` | **1.53:1** | ❌ | ❌ | ❌ |

**Leitura:** no tema escuro os 4 neon passam folgado como texto (melhor caso 5.33:1, pior 10.98:1 — todos ≥4.5:1 até em superfície elevada). **No tema claro os neon crus reprovam como texto** — o sistema já compensa via `--title-color-*` escurecidos e `--brand-text`. Qualquer uso direto de `.text-neon-blue`/`text-pink`/hex cru em texto claro é violação potencial — **[NÃO VERIFICADO] em runtime; axe pega casos reais**.

### 3.2 Tokens de texto do produto (já calibrados)

| Par | Razão | Veredito |
|---|---|---|
| `--ink` `#0B132B` × `#F4F7FB` / `#FFFFFF` (claro) | **17.11 / 18.38:1** | ✅ |
| `--ink-2` `#475569` × `#FFFFFF` / `#F4F7FB` | **7.58 / 7.05:1** | ✅ |
| `--title-color-default` claro `#0369A1` × branco/`#F4F7FB` | **5.93 / 5.52:1** | ✅ (bate com achado ONDA-010: `#0369a1` falhava só sobre navy da landing, não sobre branco) |
| `--title-color-pink` claro `#D91B7C` × `#FFFFFF` | **4.77:1** | ✅ (margem fina — 0.27 acima do mínimo) |
| `--title-color-gold` claro `#B45309` × `#FFFFFF` | **5.02:1** | ✅ |
| Neon escuro como texto sobre `--ink`-like `#0B132B` (ex.: texto neon em card claro-escuro invertido) | 10.38 / 5.34 / 11.28 / 5.67:1 | ✅ |

### 3.3 Composições de transparência / glass (aproximadas)

| Composição | Razão calculada | Nota |
|---|---|---|
| `.glass-panel` claro: `surface #FFF` a 88% sobre `#F4F7FB` → ≈`#FEFEFF`; `ink #0B132B` sobre ele | **18.24:1** | ✅ — vidro claro não degrada texto escuro |
| `.glass-panel` escuro: `surface #14141A` a 88% sobre `#0D0D0D` → ≈`#131318`; `ink #70D6FF` | **11.24:1** | ✅ |
| Título `#00D4FF` sobre glass escuro ≈`#131318` | **10.46:1** | ✅ |
| Título `#FF2D9B` sobre glass escuro ≈`#131318` | **5.38:1** | ✅ (margem 0.88) |
| `--focus-ring` escuro `#00D4FF` × `#14141A` | **10.36:1** | ✅ (≥3:1 exigido p/ foco não textual) |
| `--brand-text` claro `#007087` (mix 53% brand+preto) × `#FFFFFF`/`#F4F7FB`/`#F0EFE9` | **5.73 / 5.33 / 4.97:1** | ✅ — documentado em `globals.css:252-256` |

**Risco residual [HIPÓTESE]:** composições com `backdrop-filter` dependem do que está **atrás** do vidro (gradientes `--grad-brand`, imagens, `bg-info/15` etc.). O pior caso real pode ser pior que a aproximação acima — o próprio histórico do repo (`--critical`, `--info`, `--ok` recalibrados por achados axe em `bg-*/15` composto) mostra que badges translúcidos são o ponto frágil. **Medir em runtime é obrigatório antes de aprovar pares.**

### 3.4 Não coberto por cálculo

- Gradientes `--grad-titles`/`--grad-cta`/`--grad-brand` como **texto** (`background-clip: text` em `.vancouver-gradient-text`, `globals.css:~1668`) — contraste varia ao longo do gradiente; axe avalia cor computada (geralmente a média/início) → **falso negativo possível**; exige verificação manual/por amostragem.
- `forced-colors`: sem CSS dedicado no HEAD → em modo Alto Contraste do Windows o navegador impõe cores do sistema; `backdrop-filter`/`color-mix` translúcidos podem sumir ou virar sólido. **NÃO VERIFICADO** — exige teste manual (Windows HC / `forced-colors: active` no DevTools).

## 4. Limitações — o que axe cobre vs. o que exige manual

**axe-core (`accessibility.spec.ts`) cobre automaticamente:**
- `color-contrast` (composições computadas reais, incluindo alpha — mas não `background-clip:text` com gradiente de forma confiável);
- roles/nomes acessíveis, landmarks, `list`/`listitem`, `button-name`, `label`, `aria-*` válidos;
- `target-size` (WCAG 2.2 AA 2.5.8) onde aplicável;
- executa com `reducedMotion: 'reduce'` — ou seja, **o scan roda no modo "menos movimento"**, não no default. Achados de contraste em estados animados só aparecem se persistirem em repouso.

**Exige teste manual / fora do axe:**
- Navegação por teclado fim-a-fim (ordem de tab, foco visível em todos os interativos, sem armadilhas fora de dialogs Radix);
- Leitor de tela real (NVDA/VoiceOver) — ordem de leitura, live regions anunciando, títulos impostos pela regra `globals.css:1882` (Sora forçada pode não ser problema, mas `color` imposto pode gerar texto ilegível se o par token×fundo real divergir do calculado);
- `forced-colors: active` — glass/transparência sem fallback no HEAD;
- `prefers-reduced-transparency` / `prefers-contrast: more` — idem (só existe na branch Aurora Glass v3.x);
- Zoom 200%/400% (WCAG 1.4.4/1.4.10) e reflow;
- Contraste de gradientes como texto (amostragem visual);
- Estados `:hover`/`:focus`/`:active`/`disabled` compostos — axe escaneia o estado presente, não todos.

## 5. Riscos identificados (para handoff)

1. **[MÉDIO] SkipLink ausente neste checkout** — WCAG 2.4.1 nível A. Handoff anterior diz "mergeado em origin/main"; se `onda-037-catalogo-21-c1` não contém, é regressão de branch ou o merge ocorreu depois do base. **Reconciliar com Tess/Silas.**
2. **[MÉDIO] Sem `forced-colors`/`prefers-contrast` no HEAD** — quando Aurora Glass v3.x for integrado, o fallback existe na branch (`aurora-glass.css:688`); se algum glass do HEAD (`glass-panel`, `bh-glass`, `vancouver-*`) for promovido sem esse bloco, regride.
3. **[BAIXO-MÉDIO] Títulos neon forçados** — no escuro passam até como texto normal (≥5.3:1), mas a regra `html body :is(h1..h6)...` impede que um `h3` pequeno use cor de texto segura em contexto claro-escuro invertido; depende de inventário de uso real.
4. **[BAIXO] `prefers-reduced-motion` não cobre opacity do Framer** — fades continuam; mitigado no teste por espera, mas usuários com a preferência veem fade (não é violação WCAG — opacity não causa desconforto vestibular — mas é divergência de expectativa).
5. **[INFO] Cobertura axe ~34 rotas**; sub-rotas e estados (dialogs abertos, formulários com erro, kanban drag) não varridos — patch de expansão já proposto em ONDA-010 (`evidencias-T07/proposta-spec-rotas-publicas-a11y.patch.txt`, externo ao repo).
