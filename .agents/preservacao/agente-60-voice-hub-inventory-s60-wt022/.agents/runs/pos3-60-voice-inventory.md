# POS3-60-VOICE-INVENTORY — Inventário Voice Hub (features + lib legada)

- **Agente**: 60 — Aurora (Coordenador de Voz & Omnichannel, Squad 60)
- **Missão**: `POS3-60-VOICE-INVENTORY` (reenvio oficial; worktree anterior perdido)
- **Branch**: `agente/60-voice-hub-inventory-s60` (base `1e1ecb76b`)
- **Worktree**: `C:\Github\Birthub-360-worktrees\squads\squad-60\wt-60-voice`
- **Data**: 2026-11-26
- **Decisão vinculante do orquestrador**: PRESERVAR temporariamente o código legado. **Nada foi removido.** Este documento é inventário + proposta, não execução de remoção.

---

## 0. Sumário executivo

| Área | Estado real | Evidência principal |
|---|---|---|
| `src/lib/voice-hub/**` (backend legado, ~162 arqs) | **HTTP 100% inalcançável** — todo o router está atrás de `unavailableLegacyModule('voice-hub')` → 503 `MODULE_NOT_READY`. Porém **~8 módulos de serviço/repositório seguem vivos** como dependência interna de código canônico (`lib/voice-runtime`, `features/settings`, `features/organization-modules`, `bootstrap/workers.ts`). | `src/bootstrap/routes.ts:211` |
| `src/features/voice-hub/**` (frontend, ~133 arqs) | **Quase todo inalcançável na UI**: só 2 pontos de entrada — `VoiceHubView` (rota `/app/voice-hub/*`, aba oculta em `NAV_HIDDEN_TABS`) e `LandingInnovative` (rota pública `/landing-new`). O restante (pages/Dashboard, Studio, store, services, commands) só é referenciado por testes. | `src/components/layout/AppLayout.tsx:477`, `src/App.tsx:120` |
| Endpoints canônicos de voz | **`/api/integrations/birth-voice`** e **`/api/integrations/3cx`** já substituem o legado gated — `voiceHub.api.ts` já consome exclusivamente os canônicos. | `src/bootstrap/routes.ts:206-207` |
| Pipeline de comandos de voz (B-07, Agente 64) | Completo e testado, **sem call-site de produção** — contrato-futuro documentado pelo próprio código. | `src/features/voice-hub/commands/voice-command-router.ts:1-22` |

**Conclusão central**: não existe "voice-hub morto" no sentido de código órfão — existe um **monólito legado em dois estados**: (a) superfície HTTP selada por gate fail-closed intencional; (b) camada de serviços/repositórios ainda importada por runtime canônico. A remoção futura é viável, mas exige antes **desacoplar ~6 arquivos canônicos** de `src/lib/voice-hub/**` (ver §5 e proposta §7).

---

## 1. Inventário — módulos ativos vs inativos

### 1.1 `src/lib/voice-hub/**` — backend legado

#### 1.1.1 ATIVO-COM-CONSUMIDOR (dependência interna de código canônico — NÃO tocar)

| Módulo | Consumidor canônico | Evidência |
|---|---|---|
| `repositories/settingRepository.ts` | `features/organization-modules/infra/SettingOrganizationModulesRepository.ts:4` e `features/settings/infrastructure/PillarSettingsSettingRepository.ts:11` (Pilares de Settings — feature ativa) | import direto |
| `services/settingService.ts` (`getAiConsent`) | `src/lib/voice-runtime/providers/LLMGateway.ts:3` e `src/lib/voice-runtime/SessionManager.ts:9` | import direto |
| `services/metricService.ts` (`createMetric`) | `src/lib/voice-runtime/providers/LLMGateway.ts:4` | import direto |
| `services/webhook.service.ts` (`webhookService`) | `src/lib/voice-runtime/SessionManager.ts:8`; produz jobs na fila BullMQ `'webhooks'` | import direto |
| `services/webhookEndpointService.ts` + `repositories/webhookEndpointRepository.ts` | consumidos por `webhook.service.ts`/`webhook.worker.ts` (cadeia acima) | imports internos |
| `services/webhook.worker.ts` | `src/bootstrap/workers.ts:110` (import) e `:223` (`startWebhookWorker()` quando `embeddedWorkersEnabled`) — worker BullMQ `'webhooks'` ativo no boot | import direto |
| `validators/index.ts` (`isPrivateOrReservedHost`, `isSafePublicUrl`) | `src/lib/voice-runtime/HttpToolExecutor.ts:1`; `src/lib/voice-hub/services/webhook.worker.ts:5`; referenciado por `src/lib/security/ssrfGuard.ts:14` e `url-validator.ts:11` | import direto |
| `repositories/metricRepository.ts`, `repositories/tenantAiConsentRepository.ts` | transitivos de `metricService`/`settingService` | imports internos |
| `lib/env.ts` (`getRedisConnectionOptions`) | `webhook.service.ts:3`, `webhook.worker.ts:3` | import direto |

> ⚠️ **Ressalva de cadeia**: `src/lib/voice-runtime/**` (dono: Agente 04, fora do meu escopo) é quem consome a maioria desses serviços. Verifiquei que `voice-runtime` **não tem call-site de produção identificado** fora de `src/lib/ai/tools/{executor,registry}.ts` (que usa apenas `ToolEngine`, não `SessionManager`/`LLMGateway`). Ou seja: a cadeia `voice-runtime → lib/voice-hub` pode estar dormente, mas está **viva por contrato** — handoff aberto para o dono de `voice-runtime` (§6).

#### 1.1.2 GATED-LEGADO (HTTP inalcançável por `unavailableLegacyModule`, mas preservado — decisão humana)

Todo o restante da camada de apresentação HTTP de `src/lib/voice-hub/**`:

- `routes/*.ts` (19 routers montados em `routes/index.ts`) + `controllers/**` (raiz e `controllers/`) + `middlewares/**` + `infrastructure/{oidc,antivirus,objectStorage}.ts` + `lib/{auth-tokens,cookies,logger,requestContext}.ts` — respondem 503 antes de qualquer handler (`routes.ts:211`).
- Sub-domínios gated: `workflow`, `callLog`, `onboarding`, `brandColor`, `voiceRuntime`, `voiceOutbound`, `metrics`, `session`, `settings`, `agent`, `organization`, `user`, `ai`, `observability`, `auditLog`, `billing`, `notification`, `apiKey`, `webhookEndpoint`, `auth`, `health`, `telephony`.
- Serviços gated correspondentes: `agentService`, `apiKeyService`, `auditLogService`, `billingService`, `callLogService`, `notificationService`, `outboundCallService`, `retentionScheduler`, `sessionService`, `slaScheduler`, `telephonyProvider`, `telephonyService`, `twilioClient`, `userService`, `workflowCollabService`, `workflowRuntimeService`, `workflowService`, `audit.ts`.
- Repositórios gated: `agentRepository`, `apiKeyRepository`, `auditLogRepository`, `billingRepository`, `birthhub360CallResultRepository`, `callLogRepository`, `roleRepository`, `sessionRepository`, `tenantRepository`, `userRepository`, `workflowRepository`.
- `features/prospecting/**` (birthhub360 routes/service/validators) — **nunca montado** (ver 1.1.3).

#### 1.1.3 POSSIVELMENTE-MORTO (sem mount HTTP algum, mesmo gated)

| Arquivo | Evidência |
|---|---|
| `src/lib/voice-hub/features/prospecting/routes/birthhub360.routes.ts` | Comentário em `routes/index.ts:14-16`: "intentionally NOT mounted here — mounted directly in server.ts" — **mas não há mount em `server.ts` nem em `bootstrap/routes.ts`** (grep negativo). Só referenciado pelo próprio `.test.ts`. |
| `src/lib/voice-hub/routes/telephony.routes.ts` + `controllers/telephony.controller.ts` + `services/telephonyService.ts` + `twilioClient.ts` | Mesmo padrão: comentário cita mount "em server.ts antes de csrfProtection", porém **nenhum mount existe**. Webhooks Twilio (assinatura `X-Twilio-Signature`) inalcançáveis. Substituto canônico: `features/integrations/threecx/**` + `birth-voice/**`. |
| Controllers soltos na raiz (`agent.controller.ts`, `apiKey.controller.ts`, `auditLog.controller.ts`, `brandColor.controller.ts`, `callLog.controller.ts`, `health.controller.ts`, `metrics.controller.ts`, `notification.controller.ts`, `observability.controller.ts`, `onboarding.controller.ts`, `organization.controller.ts`, `session.controller.ts`, `settings.controller.ts`, `user.controller.ts`, `voiceRuntime.controller.ts`, `webhookEndpoint.controller.ts`, `workflow.controller.ts`, `workflowCollab.controller.ts`) | Duplicatas aparentes dos controllers em `controllers/` — verificar qual conjunto os `routes/*.ts` importam antes de qualquer proposta de dedup. |

### 1.2 `src/features/voice-hub/**` — frontend

#### 1.2.1 ATIVO-COM-CONSUMIDOR (alcançável em runtime)

| Módulo | Consumidor | Evidência |
|---|---|---|
| `components/VoiceHubView.tsx` | Rota `/app/voice-hub/*` em `AppLayout.tsx:477` (aba oculta via `NAV_HIDDEN_TABS`, mas rota registrada e funcional) | rota + `voiceHubApi` |
| `api/voiceHub.api.ts` | `VoiceHubView.tsx` — consome **somente endpoints canônicos** (`/api/integrations/birth-voice/*`, `/api/integrations/3cx/connections`, `/api/cadence/runs`) | linhas 92-198 |
| `pages/LandingInnovative.tsx` + `components/design-system/**` + `components/landing/**` | Rota pública `/landing-new` (`App.tsx:120`) | lazy import |
| `components/landing/**` (HeroSection, MetricsBar, etc.) | importados por `LandingInnovative` | árvore interna |
| `index.ts` + `types.ts` | `WebRtcTelemetryCollector` — referenciado por `tests/unit/features/voice-hub/onda3VoiceSquad60.test.ts`; sem consumidor de produção identificado | grep |
| `commands/**` (Agente 64) | pipeline B-07 completo, **contrato-futuro sem call-site** — mantido por decisão (B-07) | `voice-command-router.ts:14-22` |

#### 1.2.2 INALCANÇÁVEL-NA-UI (só testes os referenciam — preservados)

- `pages/Dashboard/*` (Admin, AgentMarketplace, AgentOS, AgentRegistry, Analytics, Billing, Developers, Docs, Governance, KnowledgeManager, Observability, Organization, Overview, Playground, Preferences, Results, Supervision, Telephony, ToolRegistry, VoiceStudio) — **nenhuma rota os monta**. Pior: chamam endpoints **sem mount** (`/api/developers/*`, `/api/billing/*`, `/api/onboarding`, `/api/observability/metrics`, `/api/audit-log`, `/api/users`, `/api/organizations`, `/api/chat`, `/api/ready`, `/api/metrics`, `/api/brand-color`, `/api/generate-*`, `/api/video-*`, `/api/call-logs`, `/api/voice/analyze`, `/api/ai/*`) → todos cairiam no catch-all 404 `/api` (`routes.ts:285`). São UI morta funcional, não só gated.
- `pages/{Landing,Login,Register,Playground,Results}.tsx` (fora de Dashboard) — sem import em `App.tsx`/`AppLayout.tsx`.
- `components/studio/**` + `store/{useStudioStore,useSessionStore,workflowPersistence,studioServerActions,simulationGraph,nodeRegistry,initialData,studioTypes,useWorkflowPersistence}.ts` — árvore do Voice Studio; consomem `/api/voice-hub/workflow*` (503) e endpoints sem mount; sem rota.
- `services/{callRecord,realtimeTranscription,telephonyProvider,vadBargeIn}.service.ts`, `recording/storage.ts`, `voip/dialer.ts`, `transcription/whisper.worker.ts`, `infra/PrismaCallRecordRepository.ts` — sem consumidor de produção (só `__tests__` e `tests/unit/**`).
- `components/{Sidebar,CommandPalette,ErrorBoundary,ThemeContext,tokens,useReducedMotion,GlobalHelpCenter,LiveSupervisor,NotificationCenter,AgentForm,D3Chart,index}` (fora de `design-system/` e `landing/`) — parcialmente duplicados com `components/design-system/`; os fora do design-system só aparecem em testes ou em `pages/Dashboard` mortas.
- `hooks/{useDeveloperSettings,useVoiceConversation}.ts`, `lib/moduleNotReady.ts` — só testes.

#### 1.2.3 DUPLICAÇÃO INTERNA (dívida, não remoção agora)

`components/design-system/{tokens,useReducedMotion,ErrorBoundary,CommandPalette,index,ThemeContext}.tsx` e os homônimos em `components/` raiz são duas cópias (uma consumida pela landing, outra pela UI morta). Registrar para futura consolidação — decisão do dono (65).

---

## 2. Consumidores de `/api/voice-hub/*`

### 2.1 Backend

- **Único mount**: `src/bootstrap/routes.ts:211` — `app.use('/api/voice-hub', authenticateToken, requireTenant, unavailableLegacyModule('voice-hub'))`. O router `src/lib/voice-hub/routes/index.ts` **não é importado por nenhum arquivo de produção** (só por `__tests__/tenant-isolation.test.ts` e pelos próprios route files). Ou seja: mesmo sem o gate, as rotas legadas não estariam montadas — o gate é a segunda camada de proteção.
- `telephony.routes.ts` e `features/prospecting/routes/birthhub360.routes.ts`: **nunca montados** (comentários citam `server.ts`, que não os monta — `server.ts` só chama `mountFeatureRoutes` de `bootstrap/routes.ts`).
- **Workers**: `bootstrap/workers.ts:223` sobe `startWebhookWorker()` (fila `'webhooks'`) quando `embeddedWorkersEnabled`. O único produtor dessa fila é `lib/voice-hub/services/webhook.service.ts`, consumido por `SessionManager` (voice-runtime) — cadeia potencialmente dormente (§1.1.1 ressalva).

### 2.2 Frontend (`src/features/voice-hub/**`)

Chamadas diretas a `/api/voice-hub/*` (todas → 503 hoje):

| Arquivo | Endpoint | Dono (matriz) |
|---|---|---|
| `store/workflowPersistence.ts:99,153` | `GET/POST /api/voice-hub/workflow` | 65 |
| `store/studioServerActions.ts:179,253,296` | `POST /api/voice-hub/workflow/publish`, `GET .../versions`, `POST .../versions/:v/rollback` | 65 |
| `components/studio/panels/VersionHistoryPanel.test.tsx`, `store/*.test.ts` | idem (testes) | 65 |
| `pages/Dashboard/Results.tsx:34` | `GET /api/call-logs` (sem prefixo — 404) | 65 |
| `pages/Dashboard/Telephony.tsx:18` | `POST /api/generate-music` (sem mount — 404) | 65 |

**Nenhuma página ativa** (`VoiceHubView`, `LandingInnovative`) chama `/api/voice-hub/*` — o Agente 65 já migrou `voiceHub.api.ts` para os canônicos (commit `b8a39713e`, handoff `65-para-00-voicehub-503-gate.md`).

### 2.3 Testes

- `tests/unit/features/voice-hub-availability-gate.test.ts` — testa o próprio gate (mock).
- `tests/unit/features/voice-hub-studio-persistence.test.ts`, `voice-hub-module-not-ready.test.ts`, `voice-hub-telephony-integrity.test.tsx`, `voice-hub-test-simulator.test.tsx`, `voice-hub-canvas-recovery.test.tsx`, `voice-hub-agent-registry.test.tsx`, `voiceHubFlow.unit.test.tsx` — exercitam a UI morta contra mocks de `/api/voice-hub/*`.
- `tests/integration/voice-hub-rls.test.ts`, `voicehub-persistence.test.ts`, `voice-transcript-encryption.test.ts`, `voice-optout-cross-channel.test.ts`, `features/voice-hub/voiceHubFlow.integration.test.tsx`, `voice-hub-connection-persistence.test.ts` — integração (precisam PG/RLS; não executados nesta missão).
- `tests/unit/lib/voice-hub/auth.controller.test.ts`, `tests/unit/voice-hub/conversationalIntelligence.service.test.ts` — unitários do legado.
- `e2e/`: **não existe** diretório `e2e/` na raiz; specs Playwright ficam em `tests/e2e/` (nenhuma referência a voice-hub encontrada lá além de `visual-audit.spec.ts` menção genérica).

---

## 3. Endpoints canônicos vs legados — efeito exato do gate

| Prefixo | Mount | Efeito |
|---|---|---|
| `/api/integrations/birth-voice` | `routes.ts:206` → `birthVoiceRoutes` (feature canônica, Agente 61) | **Ativo** — CRUD de conexões, cold-call status, call lead, suppressions (LGPD opt-out), listagem/detalhe de `VoiceCallLog` com cursor. Substitui `/api/voice-hub/call-logs`, outbound e suppressions legados. |
| `/api/integrations/3cx` | `routes.ts:207` → `threecxRoutes` (Agente 61) | **Ativo** — conexões 3CX; substitui `telephony.routes.ts`/`ThreeCXConnectionSummary` legado. |
| `/api/cadence/runs` | `routes.ts:259` → `cadenceRoutes` | **Ativo** — usado por `getActiveVoiceCadences` para toques de voz em cadências. |
| `/api/notifications`, `/api/agents` (catalog), `/api/settings/pillars`, `/api/auth/me`, `/api/feature-flags` | mounts canônicos | Ativos; alguns coincidem nominalmente com chamadas das pages mortas do Dashboard, mas com contratos diferentes (ex.: `/api/agents` é `agentCatalogRoutes` de job-roles, não o CRUD de agentes de voz legado). |
| `/api/voice-hub/*` | `routes.ts:211` | **503 `MODULE_NOT_READY` para TODA rota** — inclusive as que o router legado exporia. Fail-closed intencional (P0 #693 item 6, handoffs 17→02 e 65→00). |
| `/api/outbound/*`, `/api/dialer-3cx/*` | `routes.ts:212-213` | Mesmo gate (fora do escopo voice-hub, registrado para contexto). |
| Rotas legadas nunca montadas (`telephony.routes`, `birthhub360.routes`) | — | Inalcançáveis mesmo sem gate; cobertas apenas por testes unitários. |

---

## 4. Funcionalidades ainda usadas (evidência de código/docs)

1. **Cockpit `/app/voice-hub/*` (`VoiceHubView`)** — aba oculta, mas rota viva e funcional: conexões Birth Voices, status de cold-call, quick-dial por lead, suppressions opt-out LGPD, cadências com toque de voz. Tudo via API canônica. Evidência: `VoiceHubView.tsx`, `voiceHub.api.ts`, `moduleRegistry.ts:321-325`, `tabMeta.ts:236-261`.
2. **Landing `/landing-new` (`LandingInnovative`)** — página pública de marketing de voz com design-system próprio. Evidência: `App.tsx:120`.
3. **Pilares de Settings** (`repositories/settingRepository.ts`) — persistência de módulos/pilares usada por `features/settings` e `organization-modules`. Evidência: imports diretos citados em §1.1.1.
4. **Consentimento de IA por tenant** (`tenantAiConsentRepository` via `settingService.getAiConsent`) — consumido por `LLMGateway`/`SessionManager` do voice-runtime. Evidência: `LLMGateway.ts:3`, `SessionManager.ts:9`.
5. **Métricas de IA** (`metricService.createMetric` → `metricRepository`) — telemetria persistida por chamada LLM; a UI de Overview do Dashboard a lê, mas a produção do dado é do `LLMGateway`. Evidência: `LLMGateway.ts:4`, `overviewMetrics.ts:45,179`.
6. **Fila de webhooks de saída (`'webhooks'`)** — worker ativo no boot (`workers.ts:223`); produtor único é o `webhook.service` legado. Status: **ativo-mas-provavelmente-ocioso** (sem produtor canônico identificado).
7. **Pipeline B-07 de comandos de voz** — entregue pelo Agente 64 (`965fc4bf5`, `f960286ac`), testado, sem call-site; proposta de wiring em `.agents/handoffs/squad-60/64-para-60-voice-commands-wiring.md`.
8. **SSRF guard** — `validators/index.ts` é a referência canônica de `isPrivateOrReservedHost`/`isSafePublicUrl` citada por `lib/security/*` (mesmo que o uso direto seja do voice-runtime).

---

## 5. Plano de migração de consumidores para contratos canônicos

| # | Consumidor | Situação | Contrato canônico alvo | Dono sugerido |
|---|---|---|---|---|
| 1 | `voiceHub.api.ts` + `VoiceHubView` | ✅ **já migrado** | `/api/integrations/birth-voice`, `/api/integrations/3cx`, `/api/cadence` | 65 (feito) |
| 2 | `store/workflowPersistence.ts`, `studioServerActions.ts`, `VersionHistoryPanel` | `/api/voice-hub/workflow*` → 503 | Não existe equivalente canônico de workflow-voice. Opções: (a) manter gated até existir `/api/workflows` canônico; (b) novo endpoint sob domínio dono. **Decisão humana necessária** — workflow de voz pode nunca ter consumidor real. | 65 + 22 |
| 3 | `pages/Dashboard/Results.tsx` (`/api/call-logs`) | endpoint inexistente (404) | `/api/integrations/birth-voice/calls` (já usado por `pages/Results.tsx` e `voiceHub.api.getVoiceCalls`) | 65 |
| 4 | `pages/Dashboard/*` (restante) | endpoints sem mount (`/api/developers`, `/api/billing`, `/api/agents` CRUD, `/api/observability`, `/api/audit-log`, `/api/chat`, `/api/ready`, `/api/metrics`, `/api/brand-color`, `/api/generate-*`, `/api/video-*`, `/api/users`, `/api/organizations`, `/api/onboarding`, `/api/settings`, `/api/notifications` parcial) | Maioria tem equivalente canônico parcial (`/api/notifications`, `/api/agents` catalog, `/api/settings/pillars`, `/api/auth/me`); o resto não tem contrato — pages estão mortas e devem ser **arquivadas ou religadas a contratos reais**, não migradas 1:1. | 65 (UI) + 21 (contratos) |
| 5 | `lib/voice-runtime/{SessionManager,LLMGateway,HttpToolExecutor}` → `lib/voice-hub/{webhook.service,settingService,metricService,validators}` | dependência canônico→legado | Extrair os 4 serviços para `src/lib/voice-runtime/` ou `src/lib/shared/` (dono: 04/Agente de plataforma). Mudança pequena e de baixo risco — **pré-requisito de qualquer remoção de `lib/voice-hub`**. | 04 (voice-runtime) + 60 (lib/voice-hub) |
| 6 | `features/{settings,organization-modules}` → `repositories/settingRepository` | dependência ativa legítima | Migrar `settingRepository` para `src/lib/settings/` ou `features/settings/infra/` (dono: settings). Tabela Prisma provavelmente compartilhada (`Setting`) — verificar modelo antes. | dono de settings + 60 |
| 7 | `bootstrap/workers.ts` → `webhook.worker` | worker ativo na fila `'webhooks'` | Se webhooks de saída de voz forem descontinuados, remover worker + serviço juntos; se forem reativados, portar `webhook.service`/`webhook.worker`/`webhookEndpointService`/`webhookEndpointRepository` para `src/lib/webhooks/` (genérico, não voice-specific). | 23 (Pina) + 16 (Ivo) |
| 8 | `commands/**` (B-07) | sem call-site | Definir endpoint/WS canônico (ex.: `/api/voice/commands` ou tool do copiloto) e registro de executores reais por tipo de comando — handoff 64→60 já aberto. | 64 + 60 + 22 |
| 9 | `telephony.routes`/`birthhub360.routes` (nunca montados) | mortos por ausência de mount | Não migrar — a funcionalidade canônica já existe em `features/integrations/{threecx,birth-voice}`. Candidatos a remoção na proposta §7. | 61 + 60 |

---

## 6. Testes de compatibilidade

### 6.1 Executados nesta missão

**Nenhum teste executado** — o `node_modules` do worktree é uma junction para `C:\Github\Birthub-360\node_modules`, que está **incompleto** (diretórios `vite`, `vitest`, `typescript` sem `package.json` nem `dist` populado; `.bin` ausente). `npx vitest` falhou com `ERR_MODULE_NOT_FOUND: vite` (resolvido via cache npx, não pelo projeto). `npm install` não foi tentado por ser junction compartilhada com o checkout principal — risco de corromper o ambiente de outros agentes. **Ação para o orquestrador**: restaurar `node_modules` (reinstall no checkout principal) antes de rodar gates.

### 6.2 Necessário (quando o ambiente estiver são)

- `npx vitest run -c vitest.unit.config.ts tests/unit/features/voice-hub-availability-gate.test.ts tests/unit/features/voice-hub-module-not-ready.test.ts tests/unit/features/voice-hub/voiceCommandContract.test.ts tests/unit/features/voice-hub/onda3VoiceSquad60.test.ts` — cobre o gate 503, parser de MODULE_NOT_READY e contrato B-07 (sem PG/Redis).
- `tests/unit/lib/voice-hub/**` e `tests/unit/voice-hub/**` — unitários do legado que NÃO devem quebrar enquanto o código for preservado.
- Integração (PG/RLS): `tests/integration/voice-hub-rls.test.ts`, `voicehub-persistence.test.ts`, `voice-transcript-encryption.test.ts`, `voice-optout-cross-channel.test.ts` — **obrigatórios antes de qualquer remoção futura**, pois validam isolamento de tenant dos dados legados.
- Compatibilidade de contrato: para cada consumidor migrado (§5), teste de contrato do endpoint canônico correspondente (`tests/unit/features/integrations/birth-voice/*` já existe como referência).

---

## 7. Proposta de remoção controlada FUTURA (somente proposta — não executar)

### 7.1 Pré-condições (bloqueadores)

1. **Decisão humana específica** nomeando o que será removido (não é coberta pela decisão de "preservar temporariamente").
2. **Desacoplamento prévio** dos consumidores ativos (§5 itens 5-7):
   - mover `settingRepository` para fora de `lib/voice-hub` (settings/org-modules);
   - mover `settingService.getAiConsent`, `metricService`, `webhook.service`, `validators` para `lib/voice-runtime`/`lib/shared` ou reescrever os imports;
   - decidir o destino da fila `'webhooks'` (portar worker ou desligar `startWebhookWorker` em `workers.ts:223`).
3. **Inventário de dados**: tabelas Prisma usadas exclusivamente pelo legado (ex.: `VoiceHub*`, `WebhookEndpoint`, `CallLog`, `VoiceCallLog` vs canônico) — exigem análise de `schema.prisma` (dono 11) + evidência de que nenhuma rota canônica as lê. `VoiceCallLog` já é lido pelo endpoint canônico birth-voice — **não confundir modelos homônimos**.
4. **Janela de observação**: métricas/logs por ≥14 dias mostrando zero requests a `/api/voice-hub/*` (já garantido pelo 503, mas confirmar zero uso interno) e zero jobs na fila `'webhooks'`.

### 7.2 Ordem sugerida (menor risco → maior)

1. **features/voice-hub UI morta** (pages/Dashboard, pages soltas, store/studio, services, voip, transcription, recording, infra) — ~100 arqs, zero impacto runtime, rollback = revert do commit. Manter `VoiceHubView`, `voiceHub.api`, `LandingInnovative`, `design-system`, `landing`, `commands`, `index.ts`, `types.ts`.
2. **lib/voice-hub rotas nunca montadas** (`telephony.routes`, `birthhub360.routes` + controllers/serviços exclusivos: `telephonyService`, `twilioClient`, `birthhub360CallResultRepository`, `features/prospecting`) — inalcançáveis por definição.
3. **lib/voice-hub camada HTTP gated** (routes/, controllers/, middlewares/, infrastructure/, lib/{auth-tokens,cookies,requestContext}.ts + serviços/repositórios exclusivos) — somente após 7.1.2.
4. **lib/voice-hub serviços compartilhados** — por último, somente após migração dos consumidores canônicos; considerar **mover em vez de deletar** (viram `lib/voice-runtime` ou `lib/shared`).

### 7.3 Rollback

- Cada etapa em commit isolado por subdomínio (61/62/63/64/65 ownership), revertível independentemente.
- Manter tag/branch `archive/voice-hub-legacy-pre-removal` apontando para o SHA anterior à primeira remoção.
- Gate de aceite por etapa: `npx tsc --noEmit` + `npm run lint` + `npm run test:unit` + smoke de `/app/voice-hub` e `/landing-new` + `tests/integration/voice-*` verdes.

### 7.4 O que NÃO remover sem nova evidência

- `commands/**` (B-07) — contrato ativo do Agente 64.
- `VoiceHubView`/`voiceHub.api`/`LandingInnovative` — únicos pontos de entrada vivos.
- `repositories/settingRepository` e serviços consumidos por settings/voice-runtime — ativos.
- `webhook.worker` — ativo no boot; destino é decisão de fila (23), não de voice-hub.

---

## 8. Handoffs emitidos

- `.agents/handoffs/onda-4/60-para-22-voicehub-gate-e-rotas-legadas.md` — gate `/api/voice-hub` + rotas nunca montadas (dono de rotas: 22).
- `.agents/handoffs/onda-4/60-para-23-16-fila-webhooks-legacy.md` — worker `'webhooks'` e serviço legado (dono de filas: 23; resiliência: 24/Ivo).
- `.agents/handoffs/onda-4/60-para-04-voice-runtime-depende-de-lib-voice-hub.md` — desacoplamento canônico→legado (dono de voice-runtime: 04).
- `.agents/handoffs/onda-4/60-para-65-ui-voice-hub-morta.md` — pages/store/services inalcançáveis na UI (dono: 65).
- `.agents/handoffs/onda-4/60-para-61-endpoints-canonicos-birth-voice-3cx.md` — confirmação de cobertura canônica e candidatos mortos (dono: 61).
- `.agents/handoffs/onda-4/60-para-64-commands-sem-callsite.md` — pipeline B-07 aguarda wiring (dono: 64).
- `.agents/handoffs/onda-4/60-para-00-decisao-remocao-futura.md` — proposta §7 requer decisão humana específica.

---

## 9. Limitações e honestidade operacional

- Inventário baseado em análise estática (grep/import graph) no SHA `1e1ecb76b`; nenhum teste executado por `node_modules` incompleto (§6.1).
- "Possivelmente-morto" significa **sem consumidor encontrado por grep em `src/`, `tests/`**, não prova formal de ausência — por isso a decisão de preservação e os critérios de evidência da proposta §7.
- Não verifiquei `prisma/schema.prisma` (fora do escopo de leitura rápida e propriedade do Agente 11) — o mapeamento de tabelas exclusivas fica como pré-condição explícita.
- Duplicação `components/` vs `components/design-system/` registrada, não quantificada arquivo a arquivo.
