# AU-O02-S03 · Inventário de estados de UI (Empty / Error / Loading / Stale)

- **Agente:** 32 — Ema (Arquitetura de Informação e Estados de UI)
- **Missão:** B360-MISSAO-AURORA-UNITY-001 · Onda AU-O02 · Slot S03
- **Modo:** LEITURA (somente pesquisa/relatório; zero alteração de código)
- **Base:** `onda-037-catalogo-21-c1` @ `4a0c45071a92fa4abe3e960ae00a64c83369c59a`
- **Data:** 2026-12-04
- Convenção: **[FATO]** = verificado em arquivo:linha nesta sessão; **[HIPÓTESE]** = inferência não confirmada; **[NV]** = NÃO VERIFICADO.

---

## 1. Primitivos canônicos existentes (estado atual)

### 1.1 `src/components/feedback/` — diretório "oficial" de feedback

| Arquivo | Conteúdo | Consumidores |
|---|---|---|
| `EmptyState.tsx` | `EmptyState` com props `{title, description, actionLabel?, onAction?, icon?}`, `role="status"`, `data-testid="canonical-empty-state"`, estilo Tailwind "slate/indigo" hardcoded (não usa tokens semânticos do design system) | **[FATO] 0 consumidores** — nenhum import de `feedback/EmptyState` em `src/` |

[FATO] `src/components/feedback/` contém **somente** este arquivo. É um primitivo "canônico" morto: existe, é exportado, mas nada o importa. Contraparte visual divergente do `EmptyState` real usado no app.

### 1.2 `src/components/ui/` — primitivos efetivamente usados

| Primitivo | Arquivo | API pública (resumo) | Consumidores em `src/features` |
|---|---|---|---|
| `EmptyState` | `ui/EmptyState.tsx` | `{title, description, actionLabel?, onAction?, icon?}` — motion.div, `useReducedMotion`, `Button variant="primary"`, tokens `border-line/bg-surface/text-ink` | **47 arquivos** em features (imports diretos `components/ui/EmptyState.js` e via barrel `ui/index.ts`) |
| `Skeleton` (+`MetricSkeleton`, `CardSkeleton`, etc.) | `ui/Skeleton.tsx` | `Skeleton({className, shimmer})` + variantes nomeadas | **59 arquivos** em features |
| `OperationalStateContainer` | `ui/OperationalStateContainer.tsx` | `state: 'loading'\|'empty'\|'error'\|'stale'\|'ready'` + configs `empty/error/stale/loadingSkeleton` — **é o único primitivo que cobre os 4 estados num único componente** | **4 arquivos**: `dashboard/components/AiGatewayShowcase.tsx`, `onboarding/components/SetupWizard.tsx`, `settings/components/CompanyDedupPanel.tsx`, `settings/components/LeadDedupPanel.tsx` |
| `BlockedState` (+`SourceRequiredIcon`) | `ui/BlockedState.tsx` | `{title, description, tone: 'neutral'\|'warning'\|'info'\|'iris', icon?, actionLabel?, onAction?}` — quinto estado (bloqueio) | **4 arquivos**: `market-intelligence/InteligenciaMercadoHub.tsx`, `market-intelligence/ProspeccaoInteligenteHub.tsx`, `workspace/WorkspaceHome.tsx`, `workspace/WorkspaceRenderer.tsx` |
| `VisualState` | `ui/VisualState.tsx` | `state: 'LIVE'\|'SYNCING'\|'PROCESSING'\|'RECOMMENDED'\|'ACTION_REQUIRED'\|'BLOCKED'\|'BETA'\|'PLANNED'\|'NO_DATA'`, `size sm\|md` — **pill/badge de estado**, não container de página | **2 consumidores reais**: `components/workspace/WorkspaceReadySection.tsx`, `components/ui/CommandCenterHeader.tsx` (`characters/CharacterGalleryView.tsx` é falso positivo — variável local `visualState`) |
| `ModulePlaceholder` | `ui/ModulePlaceholder.tsx` | placeholder de módulo | **[FATO] 0 consumidores** fora do próprio arquivo |
| `ErrorBoundary` | `ui/ErrorBoundary.tsx` | classe, `{children, fallback?}`, fallback inline vermelho | **0 consumidores diretos em features** (ver duplicatas §2.3) |
| `ErrorBoundary` | `components/ErrorBoundary.tsx` (raiz) | classe, fullscreen preto + `clientLogger` | `src/App.tsx` (wrapper global) |

`ui/index.ts` exporta via `export *`: `EmptyState` (l.13), `OperationalStateContainer` (l.21), `Skeleton` (l.26), `VisualState` (l.32) — mas **não** exporta `BlockedState`, `ModulePlaceholder` nem `ErrorBoundary` (imports desses são sempre por caminho direto `ui/X.js`).

### 1.3 Duplicatas / sistemas paralelos de estados

| Sistema paralelo | Local | O que duplica |
|---|---|---|
| **Design-system próprio do voice-hub** | `src/features/voice-hub/components/design-system/index.tsx` (~1000+ linhas) | `Skeleton` (l.463), `EmptyState` (l.477, API diferente: `{title, description, icon, action}`), `Spinner` (l.539), `Alert` (l.503), `ErrorBoundary` próprio (`design-system/ErrorBoundary.tsx` + teste), `Modal`, `Button isLoading`, `useReducedMotion` duplicado (também em `components/useReducedMotion.ts`) |
| **ErrorBoundary extra do voice-hub** | `src/features/voice-hub/components/ErrorBoundary.tsx` (+teste) | terceira implementação de boundary |
| **PredictabilityNoData** | `src/features/predictability/components/PredictabilityNoData.tsx` | `PredictabilityStatusBanner` — estados loading/error/noRealData/partial **ad-hoc de domínio** (honestidade de dados, "Indisponível"), consumido por 3 hubs de predictability |
| **Ad-hoc por feature** | ~201 arquivos em `src/features` contêm literais `Carregando`/`Nenhum*`; ~69 usam `animate-pulse`; ~60 arquivos usam `isLoading`/`loading &&` | a maioria dos estados de UI hoje é **inline por feature**, não via primitivo |

[FATO] Contagens via `grep -rln` em `src/features` (tsx): `EmptyState` 47 arquivos · `Skeleton` 59 · `OperationalStateContainer` 4 · `BlockedState` 4 · `VisualState` 1 feature (+1 interno ui) · `ModulePlaceholder` 0.

---

## 2. Cobertura dos 4 estados por camada

| Estado | Primitivo dedicado | Cobertura real |
|---|---|---|
| **Loading** | `Skeleton`/`MetricSkeleton`/`CardSkeleton`; `Spinner` só no design-system voice-hub; `Button isLoading` idem | Alta adoção de Skeleton (59 arquivos), mas **sem padrão único de spinner de página**; muitos `animate-pulse`/`Carregando…` inline |
| **Empty** | `ui/EmptyState` (47 consumidores) + `feedback/EmptyState` (0) + `voice-hub EmptyState` (sistema paralelo) + `PredictabilityNoData` | Duas implementações "canônicas" divergentes (feedback vs ui) + 1 paralela + N ad-hoc |
| **Error** | Sem componente `ErrorState` exportado — o estado error existe **somente embutido** em `OperationalStateContainer` (l.91–123) e em `ErrorBoundary` (crash, não fetch) | **[FATO] Não existe primitivo `ErrorState`/`ErrorMessage` reutilizável para falha de dados.** Cada feature trata erro inline (ex.: `PredictabilityStatusBanner` com `role="alert"`) |
| **Stale** | Só embutido em `OperationalStateContainer` (`state='stale'`, banner warn + `lastUpdated`/`onRefresh`, l.125–161) | **[FATO] 4 consumidores potenciais; grep `stale` em `src/features/**/*.tsx` retorna apenas 6 arquivos e a maioria é coincidência lexical** (`voice-hub` Canvas/LiveSupervisor/AgentMarketplace, `crm/KanbanCard`). Stale de dados (cache/offline) é **praticamente não implementado em UI** — domínio tem `stale` em services/workers, não em componentes |

---

## 3. Riscos e achados

1. **[FATO] `feedback/EmptyState.tsx` é código morto divergente** — estilo slate/indigo hardcoded conflita com tokens semânticos (`--ink`, `--surface`, `border-line`) usados pelo `ui/EmptyState`. Risco de confusão para quem procurar "o" EmptyState.
2. **[FATO] Ownership ambíguo**: `src/components/ui/AGENTS.md` declara dono "Agente 03 — Design e Acessibilidade", mas o roster vigente (AGENTS.md §3) tem **33 — Célia** como Design System e **32 — Ema** como Estados de UI. `feedback/` não tem AGENTS.md próprio → cai na regra de `src/components/AGENTS.md` ("demais subpastas sem AGENTS.md seguem o dono do módulo ou escalam ao 00"). Divergência já registrada por Ória (S04, risco G5).
3. **[FATO] Quebra potencial de API**: `feedback/EmptyState` exporta `EmptyStateProps` (exportado); `ui/EmptyState` não exporta a interface (só a função, props inline). `OperationalStateContainer` importa `EmptyState` de `./EmptyState.js` (o do ui) — consolidar para `feedback/` exigiria atualizar esse import.
4. **[FATO] `OperationalStateContainer` é o embrião do padrão 4-estados** mas tem só 4/60+ módulos adotando — adoção baixíssima vs. EmptyState/Skeleton avulsos.
5. **[HIPÓTESE]** O design-system paralelo do voice-hub é herança de feature isolada (Squad 60/65); migrá-lo para `ui/` é o maior item de deduplicação do escopo, mas tem risco de regressão visual no voice-hub — exige slot próprio e testes visuais.
6. **[NV]** Não foi auditado visualmente nenhum estado (modo LEITURA, sem execução). Cobertura de `role="status"`/`aria-live`/`role="alert"` foi verificada só por leitura: `feedback/EmptyState` tem `role="status" aria-live="polite"`; `ui/EmptyState` **não tem role/aria** (só `aria-hidden` no ícone); erro do container não tem `role="alert"` no motion.div (l.93–121 — [FATO], verificar: não há role no bloco de erro); stale banner idem sem role.

## 4. Limitações

- Contagens por `grep -rln` incluem testes e falsos positivos lexicais (ex.: `visualState` em CharacterGalleryView); contagens de "ad-hoc" (201/69/60) são **teto superior**, não consumidores confirmados.
- `ui/index.ts` tem 32 exports `export *`; nem todos foram abertos — pode haver outros primitivos de estado (ex.: `Alert.tsx`) relevantes.
- Nenhum teste/build/lint executado (modo LEITURA).
