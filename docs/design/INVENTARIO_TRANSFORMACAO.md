# INVENTÁRIO DE TRANSFORMAÇÃO — AURORA GLASS v3/v3.2

**Missão**: Transformação Visual Integral do Birth Hub 360° (Aurora Glass)
**Fase**: 0 — Descoberta e Inventário (Onda 0)
**Data**: 2026-11-28 · **Base**: `feat/squad-100-criacao-20261125` @ `8b4d92729e`
**Worktree**: `D:\Github\Birthub-360` (principal)
**Status**: **PENDENTE DE APROVAÇÃO DO ORQUESTRADOR HUMANO** — nenhuma onda de
execução está liberada até este documento ser aprovado.

> Fontes canônicas: `docs/design/AURORA-GLASS-V3.md`,
> `docs/design/AURORA-GLASS-V3.2-PLANO.md`,
> `docs/design/BIRTHHUB-360-DESIGN-LANGUAGE.md`,
> `docs/design/identidade-unificada/` (diagnóstico forense 2026-11-27 —
> `01-DIAGNOSTICO-E-INVENTARIO.md` reutilizado, não re-executado).
> Método: leitura de rotas (`src/App.tsx`, `AppLayout.tsx`), auditoria
> estática por `rg` em 3 blocos paralelos (Persuade / Operate / DS-tokens),
> verificação de consumo real de imports. Evidências de auditoria visual
> renderizada (screenshots, axe) ficam para as ondas — este inventário é
> estático e marca explicitamente o que é NÃO VERIFICADO.

---

## 1. Resumo executivo

- **A fundação Aurora existe e está viva**: `src/styles/aurora-glass.css`
  (481 linhas) + `official-identity.css` (520) + `globals.css` (1990) são
  importados por `src/main.tsx` (nesta ordem — Aurora por último, maior
  prioridade). `Icon3D.tsx` existe. ~46 arquivos já consomem classes
  `aurora-*`/`bh-*`.
- **A migração está incompleta**: tokens `--type-*` **não existem** (0
  ocorrências em `src/`); classes Aurora prontas mas sem adoção:
  `.aurora-kpi`, `.aurora-halo-*`, `.aurora-title`, `.aurora-kicker`,
  `.text-neon-*`, `.aurora-glass` base e `.aurora-glass-strong`.
- **Três gerações de UI coexistem**: primitivos V1 (vivos, parcialmente
  Aurora), ilha **V2 inteira morta** (~20 arquivos + 2 CSS + `motion-v2`),
  e CSS legado avulso (`Sidebar.css`, 5 CSS concorrentes da landing,
  `luxury-tokens.css` órfão).
- **Maior massa de dívida concentrada**: `voice-hub` (~696 matches
  legado; gated por 503 backend mas `/landing-new` é pública),
  `landing` (~1.828 hex + ~300k chars de CSS concorrente),
  `characters` (~259), `intelligence` (~109), `integrations` (~64).
- **O modo Operate já está majoritariamente em tokens** — o passivo real
  de cor é menor que os números brutos sugerem porque o override
  `[data-page-accent] .text-white/.text-slate-*` (aurora-glass.css
  l.403-412) já neutraliza texto branco legado dentro do app.

---

## 2. Mapa de superfícies — classificação Persuade × Operate

### 2.1 Modo PERSUADE (público / pré-login / apresentação)

| Rota | Componente | Observações |
|---|---|---|
| `/`, `/welcome` | `features/landing/pages/Landing360.tsx` (~3.200 linhas, monólito) + `components/hero-n1/*`, `CinematicFX`, `PillarDetailModal`, `RoiSimulatorModal`, `luxury/*` | Porta de entrada; `?mode=luxury`/`?view=luxury` renderiza `LuxuryLandingPage` (Landing360.tsx:1021-1035) |
| `/login` | `Landing360 initialScreen="login"` | Login/registro vivem DENTRO do monólito Landing360 |
| `/landing-new` | `voice-hub/pages/LandingInnovative.tsx` + `.css` | Exceção documentada de landing inovadora |
| `/reset-password` | `features/auth/components/ResetPasswordScreen.tsx` | Pública |
| `/privacy`, `/terms` | `src/pages/PrivacyPolicy.tsx`, `TermsOfUse.tsx` | Públicas, limpas |
| `/privacidade/dsr/*` | `features/lgpd/pages/Dsr{Verify,Status,RequestForm}.tsx` | Públicas (canal DSR/LGPD) |
| `/book/:slug` | `features/calendar/components/PublicBookingPage.tsx` | Pública |
| `/social-selling` | `features/social-selling/components/SocialSellingHub.tsx` | Protegida + `RequireModuleAccess`; **embute 3 iframes de HTML legado** `/tools/social-selling/*.html` (l.35-45) — fora do DS |
| `/setup` | `features/onboarding/components/SetupWizard.tsx` | Protegida + ADMIN; onboarding first-run = motion Comercial autorizado |
| `/design-lab/*` | `features/design-lab/DesignLabPage.tsx` (iframe) + `neon-tokyo-buttons` | Protegida; ferramenta interna |

**Nota**: não existe componente `WelcomeScreen.tsx` — a referência da
missão corresponde a `Landing360` com `initialScreen="intro"` (o
comentário em `App.tsx:86` é histórico). `OnboardingTour` monta
condicionalmente dentro de `AppLayout` (first-run, motion Comercial).

### 2.2 Modo OPERATE (app autenticado `/app/*` + shell)

Shell: `MainLayout` (`.bh-app-canvas`) → `ModuleRail` (`.bh-module-rail` +
Icon3D) → `ModuleNavPanel` (`.bh-module-panel`) → `AppTopbar`
(`.bh-topbar` + Icon3D) → rotas lazy em `AppLayout.tsx:409-647`.

| Módulo/squad | Rotas | Componente principal | Aurora? | Dívida legada (matches hex/text-white/bg-white/backdrop-blur) |
|---|---|---|---|---|
| Hub Central | `/app`, `/app/home` | `home/CentralModulesHome*.tsx` | ◐ | 13 |
| Dashboard | `/app/dashboard` | `dashboard/components/AdaptiveDashboard` → `SinglePageDashboard` | ✅ (11 matches — tela mais migrada) | 35 |
| Workspace | `/app/workspace` | `workspace/components/WorkspaceHome.tsx` | ❌ | 0 |
| Prospecting | `/app/prospect`, `/app/prospect/inteligente` | `prospecting/components/ProspectingHub` + `prospecting-hub/*` (8 tools) | ✅ (11 arquivos) | 14 |
| CRM | `/app/crm`, `/app/crm360`, `/app/companies`, `/app/contacts`, `/app/activities`, `/app/propostas` | `CrmBoard`, `CrmOverview`, `CompanyList/Detail`, `ContactList`, `ActivityList`, `PropostasList` | ◐ (CompanyDetail 11) | ~33 |
| Mesa Tratamento | `/app/mesa-tratamento` | `mesa-tratamento/*` | ❌ | 0 |
| Signals & Risks | `/app/signals-risks{,/radar,/deal-risks}` | `SignalsAndRisksHub` | ❌ | 0 |
| Intelligence | `/app/intelligence{,/elite-agent,/pending-actions}`, `/topic_training`, `/bitrix`, `/reports` | `IntelligenceHub` + sub-telas | ◐ | **109** (SuperagentCreator 25, PredictiveScoringNbaCard 18, RobustScriptGenerator 8, SwarmDashboard 6) |
| Copiloto IA | `/app/copiloto_ia`, `/app/pending-actions` | `copiloto-ia/CopilotoIaHub` + `LeadCopilotoPanel` | ◐ | 3 |
| Comercial Inteligente | `/app/commercial_intelligence` | `commercial-intelligence/*` (8 abas) | ❌ | 7 |
| Predictability | `/app/forecast`, `/app/metas`, `/app/pipeline_ponderado`, `/app/daily-plan`, `/app/sdr-diagnostic` | `predictability/*` + `DailyPlanHub`, `JoaoReisDiagnosticHub` | ❌ | 2 |
| Sales Orchestration | `/app/playbooks`, `/app/jornadas`, `/app/processos`, `/app/roteiros` | `sales-orchestration/*` | ❌ | 2 |
| Playbook matrizes | `/app/qualification_matrix`, `/app/objections_matrix` | `playbook/*MatrixPage` | ✅ | 0 |
| Cadence | `/app/cadence` (ex-`/app/dialer`) | `cadence/CadenceHub` | ❌ | 0 |
| Chatbook | `/app/chatbook` | `chatbook/ChatbookHub` | ❌ | 13 |
| Roleplay | `/app/roleplay` | `roleplay/RoleplayHub` | ❌ | 15 |
| Gamification/War-room | `/app/gamification`, `/app/war-room` | `GamificationView`, `WarRoomArenaView` | ❌ | 13 |
| Analytics/BI | `/app/analytics`, `/app/winloss`, `/app/reports` | `analytics/*`, `WinLossAnalysis`, `ReportsHub` | ❌ | **43** (GlowChart 13, Analytics 20, CohortAnalysis 5) |
| Market Intelligence | `/app/market-intelligence{,/hub,/accounts/:id,/deck}` | `pages/Ldr`, `InteligenciaMercadoHub`, `Account360`, `LeadApprovalDeck` | ❌ | **31** (Account360 18) |
| Calendar | `/app/calendar` | `calendar/Calendar.js` | ❌ | 3 |
| Notifications | `/app/notifications` | `notifications/*` | ❌ | — |
| Automations | `/app/automations` | `automations/Automations` | ❌ | 2 |
| Integrations | `/app/integrations` | `integrations/Integrations` + painéis | ❌ | **64** (ExternalCrmPanel 7, Integrations 4) |
| Knowledge | `/app/knowledge` | `knowledge/Base` + `EditorIA` | ◐ | 5 |
| Settings | `/app/settings`, `/app/settings/pillars/:pillar`, `/app/failover`, `/app/resilience` | `Settings`, `PillarSettingsHub`, `MultiRegionFailoverPanel` | ❌ | 13 — **não usa PageTitleCard/KpiCard/EmptyState do DS** (estilos próprios `var(--*)` inline) |
| Team/Module-access/Billing | `/app/team`, `/app/module-access`, `/app/usage` | `Team`, `ModuleAccessAdmin`, `Billing` | ❌ | 0 |
| Voice Hub (gated) | `/app/voice-hub/*` | `voice-hub/VoiceHubView` + `pages/Dashboard/*` (~15 telas) + `components/studio/*` | ❌ | **696** — maior devedor; backend responde 503 `MODULE_NOT_READY` (AppLayout l.465-470); `/landing-new` pública é exceção |
| Characters | `/app/characters` | `CharacterGalleryView` (deep-link only) | ❌ | **259** — possível arte intencional ou legado; NÃO VERIFICADO |
| Editor | `/app/editor` | `document-editor/Editor.js` | ❌ | 0 |
| Social Selling (hub) | `/social-selling` | `SocialSellingHub` + `ExecutiveHeader` | ❌ | 0 + iframes legados |
| Hub legado | — | `features/hub/HubScreen` + `hub-orbit.css` | ❌ | 48 — **sem rota** (provável dead code) |
| Mobile | Capacitor bundle | `src/mobile/**` serviços + `LeadListCompact`, `FieldMeetingRecorder` | ❌ | 2 |

---

## 3. Matriz de débito por critério

Critérios (da skill `aurora-glass-system` + Constituição):
**S1** superfície na taxonomia de 5 níveis · **S2** tipografia `--type-*` ·
**S3** neon só via escala `neon-*`/derivados · **S4** sem vidro-sobre-vidro /
blur em lista · **S5** `text-on-brand` (nunca branco sobre brand) ·
**S6** motion nível correto + reduced-motion · **S7** estados UI
(loading/empty/error/stale) padronizados · **S8** WCAG 2.2 AA ·
**S9** zero AI-slop · **S10** fora do DS paralelo (V2/legado).

Severidade: **P0** bloqueia identidade · **P1** divergência visível
significativa · **P2** inconsistência localizada · **P3** higiene/dead code.

### 3.1 Fundação (bloqueia todas as ondas)

| # | Critério | Achado | Severidade | Arquivos |
|---|---|---|---|---|
| F1 | S2 | Tokens `--type-*` não existem; nenhuma tela pode adotá-los | **P0** | `src/styles/aurora-glass.css` (ou globals — decisão da Onda 1) |
| F2 | S3 | `globals.css @theme` ainda emite `--color-neon-*` como **hex literais** (l.730-737) e `:root` tem neon cru (l.211-233); `official-identity.css` não os redefine → `text-neon-blue` etc. resolvem para hex legado, não para `--color-heading-*` | **P1** | `src/styles/globals.css`, `official-identity.css` |
| F3 | S10 | **Ilha V2 100% morta**: `ui/v2`, `states/v2`, `kpi/v2`, `charts/v2`, `onboarding/v2`, `layout/v2/SidebarV2`, `features/landing/v2/Landing360V2`, `components/motion/{Reveal,MotionWrapper}`, `components/feedback/*`, `src/lib/motion-v2.ts`, `styles/{design-v2,motion-v2}.css`, `src/index.css`, `luxury-tokens.css` — zero importadores vivos | **P1** (decisão: remover × reconciliar) | ver lista §5.2 |
| F4 | S7 | **3+ gerações de estados**: `ui/EmptyState` (vivo, ~25 features) × `components/feedback/*` (morto, tem teste) × `states/v2/*` (morto) × customs locais (`PredictabilityNoData`, voice-hub DS, `OrchestrationEmptyState`, `DemoDataEmptyState`). `ErrorState`/`LoadingState`/`StaleDataIndicator` **não têm nenhum consumidor de produção** | **P1** | `src/components/{ui,feedback,states}/**`, `src/hooks/use-ui-state.ts` |
| F5 | S10 | CSS morto/órfão: `luxury-tokens.css` (331 ln, só via `index.css` que ninguém importa), `design-v2.css`, `motion-v2.css`, `index.css`, `components/landing360/*` (13 arquivos, ~191 hex), `Landing360Impeccable.*`, `voice-hub/pages/Landing.tsx`+`components/landing/*`, `pillars/viewers/*` (provável), `layout/ThemeToggle.tsx`, `features/hub/**` | **P2** | listados |
| F6 | S6 | **3 sistemas de motion tokens**: `--duration-*` (globals l.390-394: 100-500ms), `--motion-*` (aurora l.33-35: 160/240/360ms), `MOTION_DURATION` (`lib/motion.ts`) | **P2** | `globals.css`, `aurora-glass.css`, `src/lib/motion.ts` |
| F7 | — | **9/10 feature flags `design.*` inertes**; `feature-flags.ts` local é versão antiga sem safe-storage (endurecida está em `integracao/onda-8`, não mergeada). Único consumidor real: `motion-v2.ts`→`Reveal`→`Landing360V2` (todos mortos) | **P2** | `src/config/feature-flags.ts` |
| F8 | S1 | ~60% do CSS Aurora é código sem adoção: `.aurora-kpi`, `.aurora-halo-*`, `.aurora-title`, `.aurora-kicker`, `.text-neon-*`, `.aurora-glass` base/`-strong` | **P2** | `src/styles/aurora-glass.css` |
| F9 | — | `verify:design-tokens` **não existe** em package.json; scripts de auditoria de tokens existem mas não plugados (`scripts/extract-design-tokens*.ts`, `design-system-audit.js`, `design-system-capture*.ts`); gate de contraste WCAG existe só na branch `agente/33-componentes-base` (`23f61c3f6b`) | **P1** (gate de aceite) | `package.json`, `scripts/` |
| F10 | S8 | Baselines de regressão visual (`visual-regression/baselines/`, ~96 PNGs ×12 rotas) são **pré-Aurora e só `-linux`**; win32 só em `tests/e2e/visual.spec.ts-snapshots/` (10 PNGs antigos). Todo merge Aurora reprova diff até re-baseline | **P1** | `visual-regression/`, `playwright.visual.config.ts` |

### 3.2 Shell / Navegação (31 Noa)

| # | Critério | Achado | Severidade | Arquivos |
|---|---|---|---|---|
| H1 | S4/S1 | `AppTopbar` e `ModuleRail` aplicam `backdrop-blur-xl` + `bg-surface/85` **manuais sobre** `.bh-topbar`/`.bh-module-rail` que já trazem vidro — double-blur, risco de divergência | **P2** | `layout/AppTopbar.tsx:86`, `layout/ModuleRail.tsx:95` |
| H2 | S10 | `Sidebar.css` (273 ln, "Organic Spatial Enterprise", 4 acentos hardcoded) **ainda ativo** via `ModuleNavPanel` (`sidebar-nav-card`, `sidebar-card-active-*`); `ModuleNavPanel` também injeta `theme.primaryColor` via inline style + `onMouseEnter` escrevendo `style.*` (l.255-302) | **P2** | `layout/Sidebar.css`, `ModuleNavPanel.tsx` |
| H3 | S1 | `AssistantsDock`, `MobileNavDrawer`, `SyncIndicator`, `OfflineBanner` usam glass manual (`bg-surface/95 backdrop-blur-xl`, `bg-overlay/80`) em vez de `.aurora-glass-pop`/`.aurora-scrim` — classes criadas exatamente para isso | **P2** | `layout/{AssistantsDock,MobileNavDrawer,SyncIndicator,OfflineBanner}.tsx` |
| H4 | S10 | Dois sistemas de modal: `ui/Dialog` (Radix + `aurora-glass-pop`) × `ui/Modal` (`bg-black/50 backdrop-blur-xs` próprio) + `ConfirmDialog` sem glass | **P2** | `ui/{Modal,ConfirmDialog}.tsx` |
| H5 | S3 | `Button` variants `default/primary/brand/electric/lime/cosmic` usam gradientes hex divergentes do Neon (`#0369a1→#075985`, `#D4F434`, `#BEE61C`, slate) | **P1** | `ui/Button.tsx:18-55` |
| H6 | — | `domainAccent` por regex de tab em `MainLayout` (l.36-47) duplica `moduleThemes.ts`/`moduleRegistry` — duas fontes de acento | **P3** | `MainLayout.tsx`, `moduleThemes.ts` |
| H7 | — | `PageFallback` global usa `bg-white/10`/`bg-white/5` hardcoded — visível em toda navegação lazy | **P3** | `AppLayout.tsx:372-380` |
| H8 | S6 | Shell OK: `MotionConfig reducedMotion="user"` global; `PageTransition` 220ms; `NavLaunchTransition` ~1s com guards; `useReducedMotion` no lançamento | ✅ | — |

### 3.3 Modo PERSUADE (36 Léo / 37 Suri)

| # | Tela | Critério | Achado | Severidade | Arquivos |
|---|---|---|---|---|---|
| P1 | Landing360 (`/`, `/welcome`, `/login`) | S1,S2,S3,S9 | Monólito ~3.200 ln; **5 CSS concorrentes importados simultaneamente** (~300k chars): `Landing360.css` 42k + `LandingAdaptive.css` 114k + `LandingCinematic.css` 30k + `LandingRegenerationV4.css` 76k + `LandingConversionV5.css` 15k + `hero-n1/LandingHeroN1.css` 27k; ~476 hex em TSX vivos + ~191 em `components/landing360/` morto; glifos/emoji (`✦❌🧪⚡`); **zero Aurora**; estados ad-hoc | **P0** | `features/landing/pages/Landing360.tsx`, `landing/components/*`, `landing/pages/*.css` |
| P2 | Landing360 | S9 | AI-slop: neon `#00D4FF`/`#FF2D9B`/`#8B5CF6`, glass cards, gradientes — viola regra "paleta Neon é única fonte mas gradiente 360º só para halo/hero" | **P1** | idem |
| P3 | Landing360 | S6 | `useReducedMotion` presente (l.659); media queries nos CSS **parcialmente verificadas** — confirmar nos 5 arquivos | P2 | idem |
| P4 | `/landing-new` LandingInnovative | S1 | Usa `bh-platform-card` + classes próprias `bh-landing-*` que **não existem em aurora-glass.css** (homônimo confuso); `text-slate-*`/`bg-white`/`dark:` ~25 ocorrências | P2 | `voice-hub/pages/LandingInnovative.{tsx,css}` |
| P5 | `/reset-password` | S3,S6 | Hex `#00D4FF` direto (l.77-78); motion `duration:22/27 repeat:Infinity` decorativo **sem `useReducedMotion`** | P2 | `auth/components/ResetPasswordScreen.tsx` |
| P6 | Auth (login/registro dentro de Landing360) | S8 | Sem tela própria; padrões de contraste/a11y por verificar na Onda 3; WCAG 3.3.7/3.3.8/enumeração/passkeys pendentes de auditoria funcional | P1 | `landing/pages/Landing360.tsx` (seções login) |
| P7 | Onboarding `/setup` + `OnboardingTour` | S6,S7 | `SetupWizard` limpo (0 hex); **OnboardingTour importa BrandOrb/@react-three → chunk ~900kB** no primeiro acesso (AppLayout l.386-391) — impacto na primeira impressão pós-login | P2 | `onboarding/components/*`, `AppLayout.tsx` |
| P8 | `SocialSellingHub` `/social-selling` | S10,S9 | 3 iframes de HTML legado `/tools/social-selling/*.html` — superfície fora de qualquer DS | P1 | `social-selling/components/SocialSellingHub.tsx:35-45` |
| P9 | Páginas legais/DSR/booking | — | Limpos (0-4 hex); ad-hoc states apenas | P3 | `pages/*`, `lgpd/pages/*`, `calendar/PublicBookingPage` |
| P10 | Design Lab | — | `DesignLabPage` hardcoded `bg #0c1019`; ferramenta interna | P3 | `design-lab/DesignLabPage.tsx:20` |

### 3.4 Modo OPERATE — módulos (handoffs para squads de domínio)

| # | Módulo | Critério | Achado | Severidade | Squad dono (legado→novo) |
|---|---|---|---|---|---|
| O1 | voice-hub `/app/voice-hub/*` | S1,S2,S3,S10 | **696 matches legado**; design-system paralelo próprio (`components/design-system/tokens.ts` hex, Montserrat — divergência documentada em TOKEN-AUDIT.md); ~25 arquivos com backdrop-blur; 1470 ocorrências `text-white/slate/gray` (63% de todo o passivo de tipografia); gated por 503 — **prioridade depende de decisão sobre reabertura do módulo** | **P1** (ou P3 se módulo permanecer gated) | 65 Lena (`voice-hub/ui/**`) — **conflito**: AGENTS.md local dá dono exclusivo ao Agente 12; escopo da Lena cobre só `ui/**` |
| O2 | intelligence | S2,S3 | 109 matches; piores: `SuperagentCreator` (25), `PredictiveScoringNbaCard` (18 hex), `RobustScriptGenerator`, `SwarmDashboard`; sub-telas elite-agent/pending-actions/bitrix/reports/topic_training | **P1** | Squad 70 (70 Orion coord.) via handoff |
| O3 | characters | S10 | 259 matches; galeria 3D deep-link only; **NÃO VERIFICADO se arte intencional** — decisão humana necessária antes de migrar | P2? | Squad 30/70 — decisão pendente |
| O4 | integrations | S2,S3 | 64 matches (`ExternalCrmPanel` 7, `Integrations` 4, `ThreeCxConnectionCard` 2); WebhookMonitor já usa `ui/EmptyState` | P2 | Squad 50 (50 Atlas) |
| O5 | analytics + charts | S2,S7 | 43 matches (`GlowChart` 13, `Analytics` 20); charts v1 sem glass; Nara é dona de `components/charts/**` — `charts/v2` morto | P2 | 38 Nara + Squad 49 (Malu) |
| O6 | market-intelligence | S2,S3 | 31 matches (`Account360` 18, `ProspeccaoInteligenteHub` 5) | P2 | Squad 50/40 via handoff |
| O7 | dashboard residual | S2 | `SinglePageDashboard` já é referência (11 Aurora); residual 35 matches a revisar | P3 | 38 Nara |
| O8 | hub legado `features/hub/` | S10 | `HubScreen` + `hub-orbit.css` sem rota — provável dead code | P3 | confirmar e remover |
| O9 | settings | S7,S10 | Não usa DS de estados/PageTitleCard; `PillarSettingsHub` com `var(--*)` inline | P2 | Squad 30 (37 Suri?) + dono settings |
| O10 | crm/contacts/companies/activities/crm360 | S2 | Baixa dívida (0-20 matches); CompanyDetail já Aurora; CrmBoard limpo | P3 | Squad 40 (40 Ravi) |
| O11 | prospecting | — | Já bem Aurora (11 arquivos); 14 matches residuais | P3 | Squad 40/43 |
| O12 | playbook matrizes | — | Já Aurora (4 matches cada) | ✅ | — |
| O13 | commercial-intelligence, predictability, sales-orchestration, cadence, mesa-tratamento, signals-risks, team, module-access, billing, usage, automations, calendar, editor, workspace, notifications, knowledge | S2,S7 | Majoritariamente limpos (0-15 matches); estados ad-hoc — padronizar conforme Onda de estados (F4) | P2-P3 | Squads 40/46/47 |
| O14 | LiveCopilotHUD, AssistantsDock, widgets globais | S1 | Overlays globais fora de MainLayout — candidatos naturais a `.aurora-glass-pop` | P2 | 31 Noa / 66 Kiko |
| O15 | mobile (390px/Capacitor) | S4,S8 | `MobileNavDrawer`, `LeadListCompact`, `FieldMeetingRecorder`, SyncIndicator — responsividade real NÃO VERIFICADA em viewport; Alana (86) deve auditar renderizado | P1 (verificação) | 86 Alana |

---

## 4. Achados transversais críticos (consolidado)

1. **`--type-*` não existe** — pré-requisito absoluto da Onda 1 (tokens).
2. **Ilha V2 + feedback/estados mortos** — decisão de reconciliação
   obrigatória antes de qualquer migração de telas (senão migra-se para
   um sistema que será apagado).
3. **Landing360 é o maior risco único**: monólito 3.2k linhas, 5-6 CSS
   concorrentes ~300k chars, login embutido, ~670 hex, zero Aurora.
   Requer decomposição própria (Onda 3), não migração incremental cega.
4. **voice-hub é a maior dívida mas está gated (503)** — a menos que a
   missão inclua reabertura, classificar como P3 com exceção documentada;
   `/landing-new` pública entra na Onda 3 normalmente.
5. **`SocialSellingHub` embute iframes HTML legados** — fora do DS por
   construção; exige decisão (reconstruir × exceção documentada).
6. **Estados de UI sem consumidor canônico para Error/Loading/Stale** —
   a Onda 2 precisa primeiro decidir o primitivo vencedor
   (`feedback/` tem teste e dono formal Ema; `ui/EmptyState` tem ~25
   consumidores).
7. **Baselines visuais pré-Aurora** — re-baseline + geração win32 são
   pré-requisito do gate E10.
8. **Build não homologa v3.1** (registrado no plano v3.2 §12) —
   evidência de build deve rodar em worktree isolada (O1 do plano v3.2).

## 5. Itens NÃO VERIFICADOS (pendentes para ondas)

- `design-system-guide/` **não existe nesta worktree** (doc 01 o
  descreve; provável `D:\PRESERVACAO` ou outra worktree) — confirmar
  antes de depender de `tokens.json`/233 hex/screens como baseline.
- `public/design-lab/identidade-v2/03-design-system/tokens/tokens.json`
  — existência confirmada, conteúdo não auditado.
- Presença de `@media (prefers-reduced-motion)` em cada um dos 5 CSS de
  Landing360 individualmente.
- `features/hub/HubScreen`, `features/characters`, `pillars/viewers/*` —
  reachability real (greps de import não mostraram; pode haver import
  dinâmico).
- `index.css`/`luxury-tokens.css` referenciados por vite/vitest/
  Storybook configs (não inspecionados).
- Cobertura exata de `prefers-reduced-motion` por feature (28 arquivos
  com guard × ~120 com motion — interseção não calculada).
- Auditoria renderizada (screenshots light/dark × 390px/desktop, axe-core)
  — **zero evidência visual existe ainda**; é trabalho das ondas 5-6.
- Git status fino de cada arquivo untracked V2 (inferido de docs).
- Divergência `agente/33-componentes-base` × untracked V2 (citada no doc
  01; reconciliar por hash antes de merge — handoff para Onda 1).

## 6. Proposta de ondas de execução (para aprovação)

Ordem conforme a missão, ajustada aos achados:

| Onda | Escopo | Donos | Pré-requisito |
|---|---|---|---|
| **O1 — Fundação** | Tokens `--type-*` + escala `neon-*` (S2/S3); resolver CSS neon legado (F2); unificar motion tokens (F6); decidir destino da ilha V2/feedback (F3/F4); implementar `verify:design-tokens` (F9); fallback `@supports`/`data-perf="low"` | 33 Célia (+03/33 legado p/ tokens L1), 32 Ema (estados), handoff 94/99 (gate CI) | Isolamento: worktree `agente/30-aurora-glass-v32` a partir de `feat/squad-100-criacao-20261125` + cherry-pick patch v3 (plano v3.2 O1) |
| **O2 — Shell** | Consolidar vidro manual→classes (H1,H3); fundir `Sidebar.css` em tokens Aurora (H2); unificar modais (H4); corrigir `Button` paleta (H5); `domainAccent`×`moduleThemes` (H6); `PageFallback` (H7); Icon3D adoção seletiva | 31 Noa | O1 |
| **O3 — Persuade** | Decompor Landing360 (extrair CSS concorrentes, dead code `components/landing360/`, `Landing360Impeccable`, `Landing360V2`); migrar para `--type-*`/neon-scale; auth/onboarding (Suri) com WCAG 3.3.7/3.3.8; LandingInnovative (Lena, handoff voice-hub); ResetPasswordScreen; SocialSellingHub (decisão iframes); páginas legais/DSR/booking | 36 Léo, 37 Suri, 65 Lena (handoff), 39 Tina (copy/marca) | O1+O2 |
| **O4 — Operate core** | Dashboards/KPIs/charts (Nara); CRM/pipeline por squad de domínio via handoffs formais (40/42/46/49); estados UI padronizados (Ema) em todas as telas tocadas; intelligence (handoff Squad 70); integrations (handoff Squad 50) | 38 Nara, 32 Ema, squads 40/50/70 | O1+O2 |
| **O5 — Voice Hub + Mobile** | Decisão sobre gate 503; se reaberto, migração do design-system paralelo; caso contrário exceção documentada; auditoria 390px/Capacitor de todas as telas | 65 Lena, 86 Alana | O4 |
| **O6 — Gates** | Re-baseline visual (+win32); axe-core 0 serious/critical por tela; contraste AA light+dark; E1-E11 do plano v3.2; Silas (09) parecer por SHA; DoD Ória (01) por onda | 05 Luma, 34 Ari, 01 Ória, 09 Silas | todas |

## 7. Gates e aceite (inalterados da missão)

- Lint + typecheck + testes do escopo + evidência visual (screenshots
  light/dark, 390px e desktop) por entrega.
- axe-core 0 serious/critical; contraste AA nos dois temas.
- Silas (09) emite parecer APROVADO em `.agents/reviews/` por revisão
  exata (SHA) — sem parecer, nada integra.
- Identidade NO-GO até homologação do plano v3.2 — implementar conforme
  o plano, sem inventar variações.

---

*Inventário produzido pela Onda 0 (descoberta) — Agentes 30/32/39 + AUD,
execução Devin. Aguardando aprovação do Orquestrador Humano para liberar
a Onda 1 (Fundação/Tokens).*
