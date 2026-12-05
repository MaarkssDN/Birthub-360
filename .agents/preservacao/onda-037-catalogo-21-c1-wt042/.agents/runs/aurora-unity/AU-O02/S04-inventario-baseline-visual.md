# AU-O02-S04 — Inventário de baseline visual (Agente 05 — Luma)

Data: 2026-12-04 · Modo: **LEITURA** (zero escrita em código/Git; somente artefatos documentais)
Checkout: `onda-037-catalogo-21-c1` @ `4a0c45071a92fa4abe3e960ae00a64c83369c59a` (confere com lock AURORA UNITY)
Escopo: baseline visual existente no repositório. Aurora Glass v3.x **não está no HEAD** — todo baseline reflete o estado real deste checkout.

---

## 1. Preflight (T01)

| Item | Resultado |
|---|---|
| ID real | 05 — Luma (Automação E2E e Regressão Visual) |
| Modo | LEITURA — proibido subir serviços, instalar deps, alterar estado |
| Lock | `.agents/MISSAO_ATIVA-AURORA-UNITY.md`: AU-O02 = Fase 0.1 "baseline e inventário — MODO LEITURA" |
| Worktree | Suja com trabalho de outras missões — **não tocada** (git status somente leitura) |
| Portas/serviços | `docker ps`: `birthhub_postgres` (5434), `birthhub_redis` (6379), `birthhub_meilisearch` (7700), `birthhub_minio`, `birthhub_litellm` (4000), `birthhub_ollama` — todos Up/healthy há ~2h. Porta **3000 ocupada por app NÃO relacionado** ("ConductorX — Orquestrando o Futuro da IA", PID 11960; `/api/health` responde `{"service":"cx-aoc"}`) — não é o Birthub-360. Portas 3024/5173/4799 livres. |
| Conclusão preflight | Infra de dados disponível, mas **nenhum servidor do app Birthub rodando**. Qualquer captura nova exigiria subir webServer (migrations + bootstrap + Express) = mudança de estado → **BLOQUEADO** neste modo. |

## 2. Inventário de baselines/screenshots (T02/T04)

### 2.1 `visual-regression/baselines/visual.spec.ts/` — harness principal (88 PNGs)

- **88 arquivos PNG, todos `-linux`**: 22 telas × 2 temas (light/dark) × 4 viewports.
- Telas (desktop-linux, 22): `admin-module-access`, `analytics`, `automations`, `calendar`, `crm`, `dashboard`, `integrations`, `intelligence`, `login`, `prospect`, `workspace` — cada uma em light/dark.
- Viewports (`playwright.visual.config.ts`): desktop 1440×900, laptop 1366×768, tablet 768×1024, mobile 390×844. `locale pt-BR`, `timezoneId America/Sao_Paulo`, `reducedMotion reduce`, `updateSnapshots: 'none'` (verificação nunca abençoa baseline ausente).
- Determinismo (`visual-regression/deterministic-state.ts`): relógio fixo `2026-01-15T15:00:00Z`, tema via `localStorage` (`birthhub360_theme` + `atlas_theme`), tour marcado como visto, CSS global desativa animações/transições/caret, `document.fonts.ready` + settle de 300ms. Máscaras: dashboard (greeting, clock-calendar, analytics chart, revenue-signal-orb) e admin (célula de nome/e-mail do usuário).
- Spec: `visual-regression/visual.spec.ts` (213 linhas, 22 testes). Rota alvo via `page.goto('/app/...')` após `signUp` com e-mail único.
- Última atualização de baseline: commit `0b03998f02` (2026-11-18, "chore(ci): atualiza baselines visuais Linux (workflow_dispatch)"); arquivos datados Nov 20 no disco.
- **Atenção**: baselines são Linux-only. Não há baselines win32 desta suíte — execução local no Windows geraria diff de plataforma inteiro (fontes/anti-aliasing), não comparável.
- Fluxo oficial de atualização: job `visual-baselines` (workflow_dispatch) no `ci.yml` + comando `npm run test:visual:update`.

### 2.2 `tests/e2e/visual.spec.ts-snapshots/` — suíte legada (10 PNGs)

- 5 cenários × 2 temas × {linux, win32}: `dashboard-{light,dark}`, `crm-board-{light,dark}`, `contact-form-light` (contact-form só light, 5 arquivos? — na prática 10 arquivos: dashboard 4, crm-board 4, contact-form 2).
- Config: `playwright.config.ts` ignora este spec (`testIgnore`); spec roda sob config dedicada ou via seleção manual. `maxDiffPixels` 600 (dashboard, com 4 máscaras) / 1300 (crm-board) / 200 (contact-form). Comentários extensos documentam achados reais de flake (relogio, Recharts animationDuration, RevenueSignalOrb r3f).
- Baselines win32 existem → esta suíte É comparável localmente no Windows (com servidor E2E no ar).

### 2.3 `tests/e2e/visual-audit.spec.ts` + `visual-audit-playwright.config.ts` — captura exploratória

- ~50 rotas catalogadas (públicas + autenticadas: welcome, login, privacy, terms, social-selling, dashboard, workspace, prospect, crm, crm360, mesa-tratamento, intelligence, companies, contacts, activities, voice-hub, cadence, playbooks, jornadas, processos, roteiros, chatbook, roleplay, matrices, bitrix, reports, integrations, knowledge, analytics, winloss, market-intelligence, daily-plan, sdr-diagnostic, calendar, notifications, automations, usage, editor, team, module-access, settings, forecast, metas, pipeline_ponderado).
- Config dedicada: porta fixa **3024**, 1 worker, timeout 60s, sem comparação — só captura.
- Saída: `C:\Github\Birthub-360\visual-audit\<rota>.png` + `-metadata.json` (título, URL, accessibility tree flag). **Diretório `visual-audit/` não existe no checkout atual** → nenhuma evidência de captura presente.
- Observação: path absoluto Windows hardcoded no spec — não portável para Linux/CI.

### 2.4 `docs/design/screenshots/` — VAZIO

- Estrutura de diretórios existe (`current-redesign/{01-core..07-mobile}`, `redesign-before`, `redesign-after`) mas **0 arquivos**. Commit `2f7feeaa2c` (2026-11-28) removeu documentos arquivados — os PNGs não estão mais no repo. REDESIGN-CURRENT-STATE.html / BIRTHHUB-360-REDESIGN-REPORT.html permanecem como relatórios textuais.

### 2.5 Evidências visuais em `.agents/` (98 PNGs)

| Local | Qtd | Conteúdo |
|---|---|---|
| `.agents/handoffs/evidencias-vr-20261111/` | 6 | expected/actual/diff de `dashboard-light-desktop` e `hub-ia-{light,dark}-desktop` (diff visual de revisão VR, nov/2026) |
| `.agents/reviews/evidence-handoffs/fase-03/` | 12 | landing + login light/dark × desktop/tablet/mobile |
| `.agents/reviews/evidence-handoffs/pillars/` | 36 | evidências de pilares (provável revisão de redesign) |
| `.agents/reviews/evidence-handoffs/pillars-restoration/` | 30 | restauração de pilares |
| `.agents/reviews/evidence-handoffs/` (raiz) | 2 | desktop.png, mobile.png |
| `.agents/runs/navmod-evidencias/` | 4 | navegação modular |
| `.agents/runs/evidencias-personagens-29/` | 4 | personagens/ilustrações |
| `.agents/runs/evidence-impeccable/` | 4 | evidência "impeccable" |

### 2.6 Documentação de design correlata

- `docs/design/REDESIGN-CURRENT-STATE.html` (400 linhas), `BIRTHHUB-360-REDESIGN-REPORT.html` (629 linhas) — relatórios do redesign anterior (menciona "halos dourados e azuis calibrados", fundo navy).
- `docs/design/MODERNIZACAO-UI-ONDA-A.md` — diagnóstico da modernização (drift de marca: `--brand:#00d4ff`/`--brand-2:#ff2d9b` neon vs ouro `#D4AF37` documentado; shells concorrentes; Storybook ~6% cobertura).
- `docs/design/TOKEN-AUDIT.md` — inventário de tokens (inclui `shadows.glass`).
- `docs/design/BIRTHHUB-360-DESIGN-LANGUAGE.md`, `BIRTHHUB-360-DESIGN-SYSTEM.md`, `ONDA-04-MATRIZ-OPEN-SOURCE.md`.

## 3. Viabilidade de captura nova (T03) — **BLOQUEADO**

O que falta para capturar Light/Dark/breakpoints com dados sintéticos:

1. **Servidor do app**: nenhum processo Birthub escutando (porta 3000 é app estranho). Subir `npm run test:visual`/`test:e2e` dispara `webServer` do Playwright → `prisma migrate deploy` + `bootstrap-app-role.sh` + `start:e2e` = **mudança de estado no banco** → proibido neste modo.
2. **Alternativa sem estado**: `npm run dev` (Vite) serviria o SPA, mas telas autenticadas exigem backend `/api` + sessão + banco — não reproduz o harness real. Marcar como NÃO EXECUTADO.
3. **Plataforma**: baselines `visual-regression` são Linux-only; captura local Windows não é comparável (sem baselines win32 dessa suíte).
4. **Pre-requisitos que existem**: `.env.test` presente; containers postgres/redis/meilisearch saudáveis; `node_modules` não verificado (não relevante — não se instala nada em modo leitura).

**Conclusão T03**: captura nova = BLOQUEADO/NÃO EXECUTADO. O que falta: autorização para subir webServer E2E (com migrations) OU job CI `visual-baselines`/`test:visual` agendado — ambos fora do modo LEITURA.

## 4. Análise de halos/transparências/hierarquia/fontes nas evidências (T05)

- **Inspeção pixel-level: NÃO VERIFICADO** — o modelo executor não renderiza imagens (tentativa de leitura de `dashboard-light-desktop-linux.png` retornou "model does not support images"). Recomenda-se revisão visual humana/agente com visão sobre os 88 PNGs Linux ou os evidenciáveis em `.agents/`.
- Evidência indireta (código/docs, fato): `docs/design/TOKEN-AUDIT.md` lista `shadows` xs→xl + `glass`; `globals.css`, `luxury-tokens.css`, `official-identity.css` contêm tokens glass/aurora; `MODERNIZACAO-UI-ONDA-A.md` documenta drift de marca (neon `#00d4ff`/`#ff2d9b` vs ouro `#D4AF37` vs paleta pedida "azul neon, rosa neon, dourado").
- Hipótese (não verificada): baselines atuais refletem o design pré-Aurora-Glass; halos/transparências do v3.x **não** aparecem em nenhum baseline commitado — qualquer comparação futura exigirá re-golden autorizado.

## 5. Separação de diferenças (T06)

- **Esperadas (futuras)**: quando AU-O03+ implementar Aurora Glass v3.x, diffs massivos são esperados em `visual-regression` (todos os 22×2×4) e em `visual.spec.ts-snapshots` — são o *propósito* da missão medir isso.
- **Falhas/bloqueios preexistentes**: (a) baselines `visual-regression` defasadas em ~2 semanas vs HEAD (último update 2026-11-18; HEAD é onda-037) — qualquer diff atual incluiria mudanças de produto não relacionadas ao redesign; (b) `docs/design/screenshots/` vazio — "baseline visual" documental não existe mais; (c) `visual-audit` só captura, sem comparação, e output dir ausente; (d) flakes documentados em `visual.spec.ts` (relógio, Recharts, orbe 3D) mitigados por máscaras mas sensíveis a `maxDiffPixels`.
- **Bloqueios de infra**: nenhum container ausente; bloqueio é exclusivamente de *autorização de estado* (subir servidor/migrations), não de recursos.

## 6. Validação (T07)

- Cobertura do inventário: 3 harnesses Playwright + 1 spec de auditoria + 2 relatórios HTML + 1 MD de tokens + 98 PNGs de evidência em `.agents/` — **cobertura completa do que existe no checkout**.
- Riscos: baselines Linux-only limitam verificação local; staleness de ~2 semanas; path absoluto Windows no visual-audit; baseline win32 legado cobre só 3 telas.
- Limitações: sem inspeção visual de pixels (modelo sem visão); sem execução de testes (modo leitura); `node_modules`/versão Chromium não verificados.
