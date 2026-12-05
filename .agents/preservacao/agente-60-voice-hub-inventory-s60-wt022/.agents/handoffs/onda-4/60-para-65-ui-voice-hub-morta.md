# Handoff 60 → 65 (Lena — Voice Hub UI, componentes, pages, store, hooks, api)

**Data**: 2026-11-26 · **Origem**: Agente 60 — Aurora · **Ref**: `.agents/runs/pos3-60-voice-inventory.md`

## Contexto

Inventário do frontend `src/features/voice-hub/**`. Boa notícia primeiro: **`api/voiceHub.api.ts` já está 100% nos contratos canônicos** (`/api/integrations/birth-voice`, `/api/integrations/3cx`, `/api/cadence`) — seu trabalho do commit `b8a39713e` está confirmado.

## O que está VIVO no seu domínio

- `components/VoiceHubView.tsx` — rota `/app/voice-hub/*` (`AppLayout.tsx:477`); aba oculta em `NAV_HIDDEN_TABS` mas funcional.
- `pages/LandingInnovative.tsx` + `components/{design-system,landing}/**` — rota pública `/landing-new` (`App.tsx:120`).
- `commands/**` — pipeline B-07 (contrato-futuro, dono 64; não remover).
- `index.ts`, `types.ts` — WebRtcTelemetryCollector (só testes hoje).

## O que está MORTO na UI (sem rota, só testes — preservado por decisão, mas é o maior bloco de remoção futura)

- `pages/Dashboard/**` (~20 páginas) — nenhuma rota as monta; chamam endpoints **sem mount** (`/api/developers/*`, `/api/billing/*`, `/api/agents` CRUD, `/api/observability/metrics`, `/api/audit-log`, `/api/users`, `/api/organizations`, `/api/chat`, `/api/ready`, `/api/metrics`, `/api/brand-color`, `/api/generate-*`, `/api/video-*`, `/api/onboarding`, `/api/settings`, `/api/call-logs`, `/api/voice/analyze`, `/api/ai/*`) → 404 no catch-all `/api` (`routes.ts:285`). Não é o gate 503 — são endpoints que nunca existiram no backend atual.
- `pages/{Landing,Login,Register,Playground,Results}.tsx` — sem import.
- `store/{useStudioStore,useSessionStore,workflowPersistence,studioServerActions,simulationGraph,nodeRegistry,initialData,studioTypes,useWorkflowPersistence}.ts` + `components/studio/**` — consomem `/api/voice-hub/workflow*` (503) e endpoints sem mount.
- `services/{callRecord,realtimeTranscription,telephonyProvider,vadBargeIn}.service.ts`, `recording/storage.ts`, `voip/dialer.ts`, `transcription/whisper.worker.ts`, `infra/PrismaCallRecordRepository.ts`, `hooks/*`, `lib/moduleNotReady.ts` — sem consumidor de produção.
- `components/{Sidebar,CommandPalette,ErrorBoundary,ThemeContext,tokens,useReducedMotion,GlobalHelpCenter,LiveSupervisor,NotificationCenter,AgentForm,D3Chart,index}` fora de `design-system/`/`landing/` — duplicatas ou só-teste.

## Duplicação interna (dívida)

`components/design-system/{tokens,useReducedMotion,ErrorBoundary,CommandPalette,index,ThemeContext}` vs homônimos em `components/` raiz — duas cópias; a de `design-system/` é a usada pela landing viva.

## Pendências de migração (se as pages forem religadas um dia)

- `pages/Dashboard/Results.tsx:34` → trocar `/api/call-logs` por `/api/integrations/birth-voice/calls` (já é o padrão de `pages/Results.tsx` e `voiceHub.api.getVoiceCalls`).
- Workflow do Studio (`/api/voice-hub/workflow*`) **não tem contrato canônico** — precisa decisão (endpoint novo ou arquivar o Studio).
- Demais endpoints: avaliar caso a caso com Agente 21 se houver intenção de reviver o Dashboard.

## Evidências

Relatório §1.2, §2.2, §5 itens 3-4; `src/App.tsx:56,120`; `src/components/layout/AppLayout.tsx:477`.
