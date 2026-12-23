# MATRIZ DE PROPRIEDADE — 100 AGENTES (BIRTH HUB 360)

**Revisão 2026-11-24 (pós-Onda 3):** reconciliação de caminhos órfãos/divergentes conforme `.agents/runs/matriz-reconciliacao-proposta-20261124.md` e deliberações do Orquestrador Humano: `src/features/cadence/**`→44 (formalizado), `src/features/integrations/**` distribuído por subdiretório entre 50–59 e donos de domínio (stripe→26, chatwoot→66, threecx/birth-voice→61), `src/lib/voice-hub/**`→60 até decisão de decommission (preservação temporária ordenada), `src/lib/auth{,-client}.ts`→96, `src/config/env.ts`→98, `src/bootstrap/routes.ts`→22, `src/features/crm360/**`→42, `src/features/mobile/**`→80/85/87/88/45. Itens `src/api/**` marcados como reservado (não implementado).

## Squad 00 — QA, LGPD e Auditoria
| ID | Diretórios e Ficheiros OBRIGATÓRIOS |
|:---|:---|
| `00` | `server.ts`, `package.json`, `.agents/ESTADO_ATUAL.md` |
| `01` | `.agents/templates/**` |
| `02` | `tests/setup/**`, `jest.config.js`, `vitest.config.ts` |
| `03` | `tests/unit/**` (co-propriedade governada: cada especialista 01–99 pode criar/editar o arquivo `*.test.ts(x)` dedicado exclusivamente ao seu módulo sob revisão do Agente 09; suítes transversais e `tests/architecture/**` são exclusivas do 03), `tests/architecture/**` |
| `04` | `tests/integration/**` |
| `05` | `tests/e2e/**`, `cypress/**`, `playwright.config.ts` |
| `06` | Acesso de leitura global (Auditoria de persistência) |
| `07` | `docs/lgpd/**` |
| `08` | `src/features/lgpd/**`, `src/features/privacy/**`, `src/shared/services/dataSubject*.ts` (governança/documentação LGPD: `07`) |
| `09` | `.agents/reviews/**` |

## Squad 10 — Dados e Multi-Tenancy
| ID | Diretórios e Ficheiros OBRIGATÓRIOS |
|:---|:---|
| `10` | `src/lib/db/index.ts`, `src/lib/prisma.ts`, `src/lib/prisma-interceptors.ts`, `src/lib/__tests__/prisma-interceptors.unit.test.ts` |
| `11` | `prisma/schema.prisma` |
| `12` | `prisma/migrations/**` |
| `13` | `src/lib/tenant-prisma.ts`, `scripts/security/rls-coverage.ts`, `scripts/security/check-rls-coverage.ts`, `supabase/migrations/**` (se aplicável) |
| `14` | `prisma/seed.ts`, `tests/fixtures/**` |
| `15` | `src/lib/db/retention/**` |
| `16` | `src/lib/db/queries/**`, `src/lib/queue/**`, `src/workers/**` |
| `17` | `src/lib/cache/**`, `redis.config.ts` |
| `18` | `src/features/audit-logs/**` |
| `19` | `scripts/backup/**`, `scripts/verify-integrity.ts` |

## Squad 20 — Core Backend, APIs e Billing
| ID | Diretórios e Ficheiros OBRIGATÓRIOS |
|:---|:---|
| `20` | `src/bootstrap/**` (exceto `observability.ts` do 95, `auth.ts` do 96 e `routes.ts` do 22); `src/api/index.ts`, `src/api/router.ts`, `src/api/controllers/**`, `src/api/schemas/**`, `src/api/middlewares/**` = **reservado — não implementado** (superfície HTTP real vive em `src/bootstrap/routes.ts` e `src/features/*/routes/**`) |
| `21` | `src/api/schemas/**`, `openapi.yaml`, `docs/openapi.yaml`, `postman/specs/**` |
| `22` | `src/bootstrap/routes.ts`, `src/api/controllers/**`, `src/api/middlewares/**` (exceto `rate-limit.ts` do 25), `src/shared/middlewares/**` (exceto `authenticateToken.ts` e `authorization.ts` do 96/97), `src/middleware/**`, `src/features/integrations/routes/**` |
| `23` | revisão de filas/BullMQ (sem propriedade de `src/lib/queue/**`, que é do `16`) |
| `24` | `src/lib/resilience/**`, `src/lib/queue/dlq/**` |
| `25` | `src/api/middlewares/rate-limit.ts` |
| `26` | `src/features/billing/payments/**`, `src/features/billing/webhooks/**`, `src/features/integrations/stripe/**` |
| `27` | `src/features/billing/entitlements/**`, `src/config/{module-catalog,capability-catalog,product-modules,access-policy,job-role-catalog}.ts` |
| `28` | `src/features/onboarding/import/**` |
| `29` | `src/features/webhooks/outbound/**` |

## Squad 30 — Produto, UX e UI
| ID | Diretórios e Ficheiros OBRIGATÓRIOS |
|:---|:---|
| `30` | `src/components/index.ts` |
| `31` | `src/App.tsx`, `src/components/layout/**` |
| `32` | `src/components/feedback/**` (Loading, Empty, Error) |
| `33` | `src/components/ui/**`, `tailwind.config.js`, `src/styles/**` |
| `34` | `src/components/a11y/**` |
| `35` | `src/components/motion/**` |
| `36` | `src/features/landing/**` |
| `37` | `src/features/onboarding/ui/**` |
| `38` | `src/features/analytics/ui/**`, `src/components/charts/**` |
| `39` | `identidade-visual/**`, `documentacao-aplicacao/**`, `src/config/brand.ts` |

## Squad 40 — CRM e Receita
| ID | Diretórios e Ficheiros OBRIGATÓRIOS |
|:---|:---|
| `40` | `src/features/crm/index.ts`, `src/features/crm/types.ts`, `src/features/crm/components/**` |
| `41` | `src/features/crm/leads/**`, `src/features/crm/contacts/**`, `src/features/activities/**` |
| `42` | `src/features/crm/deals/**`, `src/features/crm/pipelines/**`, `src/features/crm360/**` |
| `43` | `src/features/crm/scoring/**`, `src/features/prospecting/**`, `src/config/prospecting-integrations.ts` |
| `44` | `src/features/crm/cadences/**`, `src/features/cadence/**` |
| `45` | `src/features/crm/tasks/**`, `src/features/calendar/**`, `src/features/mobile/server/**` |
| `46` | `src/features/crm/forecast/**` |
| `47` | `src/features/crm/routing/**`, `src/config/playbooks.ts` |
| `48` | `src/features/crm/deduplication/**` |
| `49` | `src/features/crm/analytics/**`, `src/features/commercial-intelligence/**` |

## Squad 50 — Integrações Externas e Bitrix24
| ID | Diretórios e Ficheiros OBRIGATÓRIOS |
|:---|:---|
| `50` | `src/lib/integrations/index.ts`, `src/lib/integrations/integrationSettings.repository.ts`, `src/features/integrations/bitrix/**` (demais arquivos não listados em 51–54/59 — coordenação, rotas `hubTasks`/`dailyPlan*`/`leads`/`deals`/`ownershipGuard`, `service/{dailyPlan*,deals,hubTasks,leads,ownershipGuard,syncRules}.ts`, `infra/**`), `src/features/integrations/components/**` (exceto `externalCrm/**` do 54) |
| `51` | `src/lib/integrations/bitrix/client.ts`, `src/features/integrations/bitrix/client.ts`, `src/features/integrations/bitrix/bitrix.service.ts`, `src/features/integrations/bitrix/service/{client,connections,settings,tokenRefreshLock}.ts` |
| `52` | `src/lib/integrations/bitrix/batch/**`, `src/features/integrations/bitrix/{paginatedExtractor.ts,service/extraction*.ts}`, `src/features/integrations/bitrix/jobs/**` |
| `53` | `src/features/integrations/bitrix/{bitrix.webhook.ts,bitrixWebhook.queue.ts}`, `src/features/integrations/bitrix/service/{outboundSync,idempotentSync}.ts`, `src/lib/integrations/webhookIdempotency.ts` |
| `54` | `src/lib/integrations/bitrix/mapping/**`, `src/features/integrations/bitrix/bitrixFieldMap.ts`, `src/features/integrations/bitrix/service/{userMapping,customFields}.ts`, `src/features/integrations/{hubspot,monday,pipedrive,rdstation,shared}/**`, `src/features/integrations/components/externalCrm/**` |
| `55` | `src/lib/integrations/email/**`, `src/features/integrations/email/**` |
| `56` | `src/lib/integrations/whatsapp/**`, `src/features/integrations/whatsapp/**` |
| `57` | `src/lib/integrations/calendar/**`, `src/features/integrations/google/**` |
| `58` | `src/lib/integrations/erp/**`, `src/features/integrations/{omie,signature,slack}/**` |
| `59` | `src/lib/integrations/monitoring/**`, `src/features/integrations/bitrix/service/{driftMonitor,syncLogs,metrics}.ts`, `src/features/integrations/bitrix/services/**` |

## Squad 60 — Voz e Omnichannel
| ID | Diretórios e Ficheiros OBRIGATÓRIOS |
|:---|:---|
| `60` | `src/features/voice-hub/{index.ts,types.ts}`, `src/lib/voice-hub/**` (módulo legado — dono único até deliberação de decommission; ordem humana 2026-11-24: preservar temporariamente) |
| `61` | `src/features/voice-hub/voip/**`, `src/features/voice-hub/services/{telephonyProvider.service.ts,vadBargeIn.service.ts}`, `src/features/integrations/{threecx,birth-voice}/**` (preservar "ABERTURA OBRIGATÓRIA" do birth-voice — consentimento LGPD) |
| `62` | `src/features/voice-hub/recording/**`, `src/features/voice-hub/infra/**`, `src/features/voice-hub/services/callRecord.service.ts` |
| `63` | `src/features/voice-hub/transcription/**`, `src/features/voice-hub/services/realtimeTranscription.service.ts` |
| `64` | `src/features/voice-hub/commands/**` |
| `65` | `src/features/voice-hub/{ui,components,pages,store,hooks,lib,api}/**` |
| `66` | `src/features/notifications/inbox/**`, `src/features/integrations/chatwoot/**` |
| `67` | `src/features/notifications/templates/**` |
| `68` | `src/features/notifications/realtime/**` |
| `69` | `src/features/notifications/opt-out/**` |

## Squad 70 — IA e Enxame
| ID | Diretórios e Ficheiros OBRIGATÓRIOS |
|:---|:---|
| `70` | `src/lib/ai/index.ts` |
| `71` | `src/lib/ai/agents/**` |
| `72` | `src/lib/ai/tools/**` |
| `73` | `src/lib/ai/rag/**`, `src/lib/ai/vector-db/**` |
| `74` | `src/features/ai-copilot/**` |
| `75` | `src/lib/ai/nlp/**` |
| `76` | `src/features/automations/**` |
| `77` | `src/lib/ai/guardrails/**` |
| `78` | `src/lib/ai/finops/**` |
| `79` | `tests/evals/**` |

## Squad 80 — Mobile
| ID | Diretórios e Ficheiros OBRIGATÓRIOS |
|:---|:---|
| `80` | `src/mobile/index.ts`, `src/features/mobile/index.ts` |
| `81` | `capacitor.config.ts`, `src/mobile/plugins/**` |
| `82` | `android/**` |
| `83` | `ios/**` |
| `84` | `src/mobile/push/**`, `src/mobile/deeplinks/**` |
| `85` | `src/mobile/offline/**`, `src/features/mobile/offlineSync.service.ts`, `src/features/mobile/services/offlineSyncQueue.service.ts`, `src/features/mobile/services/offlineStorageAdapter.ts` |
| `86` | `src/mobile/ui/**` |
| `87` | `src/mobile/native-audio/**`, `src/features/mobile/audioRecording.service.ts`, `src/features/mobile/components/FieldMeetingRecorder.tsx`, `src/features/mobile/mobileEdgeAi.service.ts` (revisão obrigatória do 72) |
| `88` | `src/mobile/security/**`, `src/features/mobile/services/encryptedOfflineStorage.service.ts` |
| `89` | `src/mobile/telemetry/**` |

## Squad 90 — Infraestrutura e SecOps
| ID | Diretórios e Ficheiros OBRIGATÓRIOS |
|:---|:---|
| `90` | `infrastructure/README.md`, `src/config/network.ts`, `nginx/**`, `Caddyfile.oci`, `Caddyfile*` (ingress Helm em `charts/**`: `92`) |
| `91` | `infrastructure/terraform/**`, `infrastructure/aws/**` |
| `92` | `charts/**`, `infrastructure/k8s/**` |
| `93` | `Dockerfile`, `docker-compose*.yml`, `infrastructure/docker/**` (serviços de observabilidade revisados por `95`) |
| `94` | `.github/workflows/**`, `scripts/deploy/**` |
| `95` | `infrastructure/observability/**` |
| `96` | `src/lib/auth/**` |
| `97` | `src/lib/auth/rbac/**` |
| `98` | `infrastructure/secrets/**` |
| `99` | `scripts/security/**` (exceto `rls-coverage.ts` e `check-rls-coverage.ts`, do Agente 13), `.semgrep.yml` (e similares) |

## Squad 100 — Production Recovery & Quality Engineering

Squad transversal de recuperação e estabilização criado pela OPERAÇÃO
PHOENIX — MISSÃO 000 (2026-11-25). **Não possui domínio de produto
permanente.** A escrita em código de produção exige autorização explícita
da missão despachada por `100 — Catarina` ou handoff formal do
proprietário do domínio. Ver `.agents/squads/100-production-recovery/05-MATRIZ-OWNERSHIP.md`.

| ID | Nome | Domínio de atuação (diagnóstico) | Escrita autorizada |
|:---:|:---|:---|:---|
| `100` | Catarina | Coordenação do squad, `.agents/runs/squad-100/**` | `.agents/squads/100-production-recovery/**`, `.agents/runs/squad-100/**`, `.agents/handoffs/squad-100/**` |
| `101` | Rafael | `src/**` — TypeScript, imports, lógica, contratos internos | Somente `.agents/runs/squad-100/**` (Investigador) |
| `102` | Helena | `src/**` — correção de TS e lógica | Conforme missão autorizada por `100` |
| `103` | Breno | Arquitetura, testes de regressão, `tests/**` | Somente `.agents/runs/squad-100/**` (Validador) |
| `104` | Marina | `tests/unit/**`, `tests/integration/**`, fixtures, mocks | Somente `.agents/runs/squad-100/**` (Investigador) |
| `105` | Caio | `tests/**` — correção de testes e contratos | Conforme missão autorizada por `100` |
| `106` | Bianca | Cobertura, isolamento, determinismo de testes | Somente `.agents/runs/squad-100/**` (Validador) |
| `107` | Lucas | `tests/e2e/**`, Playwright, jornadas críticas | Somente `.agents/runs/squad-100/**` (Investigador) |
| `108` | Ester | Correção de regressões funcionais e visuais | Conforme missão autorizada por `100` |
| `109` | Otávio | Estabilidade E2E, flaky tests, paridade de ambientes | Somente `.agents/runs/squad-100/**` (Validador) |
| `110` | Frederico | `.github/workflows/**`, diagnóstico de pipelines | Somente `.agents/runs/squad-100/**` (Investigador) |
| `111` | Valentina | `.github/workflows/**` — correção de CI/CD | Conforme missão autorizada por `100` |
| `112` | Miguel | Pipelines, builds, gates de CI | Somente `.agents/runs/squad-100/**` (Validador) |
| `113` | Yasmin | `src/lib/auth/**` — login, tokens, sessões | Somente `.agents/runs/squad-100/**` (Investigador) |
| `114` | Samuel | RBAC, RLS, IDOR, isolamento multi-tenant | Conforme missão autorizada por `100` |
| `115` | Laura | Testes negativos de segurança, regressão de segurança | Somente `.agents/runs/squad-100/**` (Validador) |
| `116` | Noemi | `prisma/**`, migrations, integridade de dados | Somente `.agents/runs/squad-100/**` (Investigador) |
| `117` | Isabela | `src/lib/queue/**`, `src/workers/**`, Redis, BullMQ | Conforme missão autorizada por `100` |
| `118` | André | APIs, contratos, persistência entre serviços | Somente `.agents/runs/squad-100/**` (Validador) |
| `119` | Renata | `src/**` frontend — React, rotas, componentes | Somente `.agents/runs/squad-100/**` (Investigador) |
| `120` | Gustavo | Web, mobile, responsividade, componentes | Conforme missão autorizada por `100` |
| `121` | Celeste | WCAG 2.2 AA, funcionalidade, regressão visual | Somente `.agents/runs/squad-100/**` (Validador) |
| `122` | Daniel | `Dockerfile`, `docker-compose*`, `infrastructure/**` | Somente `.agents/runs/squad-100/**` (Investigador) |
| `123` | Priscila | Gargalos, capacidade, confiabilidade | Conforme missão autorizada por `100` |
| `124` | Felipe | Health checks, métricas, alertas, observabilidade | Somente `.agents/runs/squad-100/**` (Validador) |
| `125` | Teresa | Biome, ESLint, formatação, estilo | Somente `.agents/runs/squad-100/**` (Investigador) |
| `126` | Vinícius | Lint, formatação, violações técnicas | Conforme missão autorizada por `100` |
| `127` | Manuela | Integridade semântica, regressão de qualidade estática | Somente `.agents/runs/squad-100/**` (Validador) |
| `128` | Beatriz | Gates de CI, prontidão de release, riscos de produção | Somente `.agents/runs/squad-100/**` (Investigador) |
| `129` | Henrique | Jornadas críticas, critérios de aceite de release | Conforme missão autorizada por `100` |
| `130` | Joana | Backup, restore, rollback, prontidão operacional | Somente `.agents/runs/squad-100/**` (Validador) |

## Squads Funcionais AUD e GIT (células, criados 2026-11-26)

Squads de **verificação e integração** institucionalizados pela Missão
Mestre do Orquestrador Humano (pacote `B360_SQUADS_AUDITORIA_E_GIT_TXT`).
Células `AUD-01..10` e `GIT-01..10` **não são IDs de agente** — mobilizam
agentes existentes 00–130 por missão. Ver
`.agents/squads/audit-independent/` e
`.agents/squads/git-integration-operations/`.

| Célula/Entidade | Ownership de artefatos |
|:---|:---|
| Coordenador Squad AUD (pendente ratificação) | `.agents/squads/audit-independent/**` |
| `AUD-01..AUD-10` | `.agents/audits/squad-auditoria/AUD-NN/` (evidências); `.agents/reviews/AUD-*.md` (pareceres finais) |
| Coordenador Squad GIT (pendente ratificação) | `.agents/squads/git-integration-operations/**` |
| `GIT-01..GIT-10` | `.agents/git-ops/GIT-NN/` (autorizações, inventários, dossiês) |
| Ambos | `.agents/runs/squads-auditoria-git-20261126/**`, `.agents/handoffs/` |

**Limites:** Squad AUD não escreve código de produto (somente leitura +
evidências); Squad GIT não escreve código de produto e opera Git somente
com autorização específica por ação. Propriedade de
`.github/workflows/**` e `scripts/deploy/**` permanece do Agente 94;
`.agents/reviews/09-*` permanece do Agente 09; `.agents/templates/**`
permanece do Agente 01 (templates dos squads ficam em seus próprios
diretórios até promoção formal).
| `96` | `src/lib/auth/**`, `src/lib/auth.ts`, `src/lib/auth-client.ts` |
| `97` | `src/lib/auth/rbac/**` (precedência sobre o guarda-chuva do 96) |
| `98` | `infrastructure/secrets/**`, `src/config/env.ts` |
| `99` | `scripts/security/**` (exceto `rls-coverage.ts` e `check-rls-coverage.ts`, do Agente 13), `.semgrep.yml` (e similares), `.trivyignore.yaml`, `docs/security/**` |
