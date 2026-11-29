# 01 — Diagnóstico Atualizado dos 11 Módulos, Inventário Funcional e Matrizes Técnicas

**Base verificada:** `origin/main` (`9dbb4445c9`) + `integracao/onda-8` (`564844ee44`)  
**Status:** **NO-GO GLOBAL** · Metodologia objetiva sem percentuais subjetivos.

---

## 1. Metodologia Objetiva de Maturidade (Sem Percentuais Subjetivos)

Cada módulo e funcionalidade é avaliado em **6 dimensões binárias/graduadas verificáveis por evidência**:

| Dimensão | Nível 0 (Ausente) | Nível 1 (Parcial / Estático / Simulado) | Nível 2 (Implementado sem Gate Completo) | Nível 3 (Operacional & Homologado no SHA) |
| :--- | :--- | :--- | :--- | :--- |
| **D1 · Interface (UI/UX/Estados)** | Sem tela | Estática / mock / falta estado | Telas reais + 5 estados | Alinhada à Identidade Unificada + A11y AA |
| **D2 · Backend & Persistência** | Sem rota/model | Mock/seed em memória ou stub | Rotas + Prisma reais | Contratos OpenAPI + Zod + migrações zero-downtime |
| **D3 · Wiring & Integração** | Desconectado / 404 / 503 | Wiring parcial ou sem erro tratado | Front ↔ Back ↔ Worker ligados | E2E ponta a ponta + webhooks/filas resilientes |
| **D4 · Segurança, RBAC, RLS & LGPD** | Sem guarda | RBAC ou RLS parcial | RBAC + RLS + sanitização PII | Testes negativos + AuditLog append-only + parecer AUD |
| **D5 · Testes & Qualidade** | Sem testes | Só unitários parciais | Unit + Integration passando | Unit + Integration + E2E + Carga + A11y no SHA |
| **D6 · Homologação & Auditoria** | Não auditado | Parecer antigo / SHA obsoleto | Auditado em frente isolada | Parecer `APROVADO` do Agente 09/AUD no SHA final |

### Taxonomia Oficial de Classificação Individual
`Operacional e homologada` · `Operacional e aguardando homologação` · `Implementada parcialmente` · `Frontend sem backend` · `Backend sem frontend` · `Implementada sem wiring` · `Implementada sem persistência` · `Interface estática` · `Implementação simulada` · `Implementação legada` · `Bloqueada` · `Duplicada` · `Planejada` · `Não implementada` · `Não verificável`.

---

## 2. Reconciliação: 59 Rotas/Funcionalidades × 90 Fichas × 33 Requisitos (Documento Mestre V4)

- **`docs/product/MAPA-MODULOS.md`** (base histórica `33edc320f0e6`): listava **54 `TabType`**, **59 rotas sob `/app/*`** e **16 rotas fora de `/app`** (75 entradas totais).
- **Documento Mestre V4 (`ENTREGA-02` / `ENTREGA-04` / `ENTREGA-05`)**: estrutura os **11 módulos oficiais** em **33 requisitos canônicos (`REQ-*`)**, **33 regras de negócio (`RN-*`)**, **33 critérios de aceite (`AC-*`)** e **20 jornadas ponta a ponta (`JOR-01`..`JOR-20`)** (além das fichas detalhadas de subfuncionalidades que compunham o mapeamento anterior de ~90 fichas).
- **Código real em `origin/main` (`9dbb4445c9`)**: possui **58 pastas em `src/features/`**, **~65 mounts de API em `src/bootstrap/routes.ts`** (3 deles travados em `503 MODULE_NOT_READY`) e **164 models Prisma**.
- **Divergências reconciliadas**:
  1. `settings_*` (8 rotas): eram classificadas como `mock` no `MAPA-MODULOS.md`; em `origin/main`, usam `pillarSettingsApi` (`/api/settings/pillars`), passando para `Operacional e aguardando homologação` (pendente enforcement real nos fluxos de negócio).
  2. `forecast`, `metas`, `pipeline_ponderado` (3 rotas): eram `mock` hardcoded; em `origin/main`, consomem `predictabilityApi` (reais), faltando Cockpit Preditivo P10/P50/P90, Simulador What-If e calibração histórica completa.
  3. `/setup` (`SetupWizard`): era `quebrado` (404); em `origin/main`, `/api/organization-modules` está montado e funcional.
  4. `copiloto_ia` (`/app/copiloto_ia`) vs `src/features/copiloto-ia`: rota ainda aponta para `EliteCommercialAgentWorkspace` (alias), enquanto `src/features/copiloto-ia` tem backend/NBA próprio — **Implementada sem wiring completo de UI dedicada**.
  5. `M10 — Mobile & Field Sales`: possui backend parcial (`mobileFieldMeeting`, `offlineSync`, `deeplinks/handler`), mas **não possui Cockpit Web `/app/field-sales`**, roteiro de visitas, geolocalização nem check-in.

---

## 3. Diagnóstico Atualizado dos 11 Módulos + Hub Central

| Módulo | Rotas / Superfícies Principais | D1 (UI) | D2 (Back) | D3 (Wiring) | D4 (Sec/RLS) | D5 (Testes) | D6 (Homol.) | Classificação Consolidada do Módulo | Principais Lacunas Obrigatórias |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :--- | :--- |
| **Hub Central** | `/app`, `/app/dashboard`, `/app/workspace`, `/app/home` | 2 | 2 | 2 | 2 | 2 | 1 | Operacional e aguardando homologação | Unificar `AdaptiveDashboard` × `WorkspaceHome` × `CentralModulesHome` (piloto Identidade Unificada); remover `PlaceholderWidget` em `WorkspaceRenderer`. |
| **P01 · Hub Comercial** | `/app/crm`, `/app/crm360`, `/app/companies`, `/app/contacts`, `/app/activities`, `/app/propostas` | 2 | 2 | 2 | 2 | 2 | 1 | Operacional e aguardando homologação | Merge `SQ100-01` (`fb6d5f201e`); resolver `SQ100-04` (`pipelineId=null`); reconciliar máquina de estados do Kanban, criação manual Lead/Negócio, comparação de propostas e a11y. |
| **P02 · Inteligência de Mercado** | `/app/prospect`, `/app/prospect/inteligente`, `/app/market-intelligence/*` | 2 | 2 | 2 | 2 | 2 | 1 | Operacional e aguardando homologação | Outbound atrás de `503 MODULE_NOT_READY`; validar ledger transacional de créditos de enriquecimento, transparência de fontes, proteção SSRF e autorização multi-tenant. |
| **P03 · Orquestração de Vendas** | `/app/cadence`, `/app/daily-plan`, `/app/mesa-tratamento`, `/app/playbooks`, `/app/jornadas`, `/app/processos`, `/app/roteiros`, `/app/roleplay`, `/app/chatbook`, `/app/qualification_matrix`, `/app/objections_matrix`, `/app/topic_training`, `/app/editor` | 2 | 2 | 1 | 2 | 1 | 1 | Implementada parcialmente | Eliminar quaisquer resquícios de seed sintético em `SalesOrchestrationService`; integrar Round-Robin ponderado (`round-robin.ts`), 3CX, opt-out e horários comerciais (`businessWindow.ts`) ponta a ponta. |
| **P04 · Performance Comercial** | `/app/analytics`, `/app/winloss`, `/app/reports`, `/app/gamification`, `/app/commercial_intelligence` | 2 | 2 | 2 | 2 | 2 | 1 | Operacional e aguardando homologação | Garantir zero dados fictícios, cohorts consistentes, gráficos acessíveis (WCAG AA), consistência temporal e testes de carga (`k6`). |
| **P05 · Previsibilidade Comercial** | `/app/forecast`, `/app/metas`, `/app/pipeline_ponderado` | 2 | 2 | 2 | 2 | 1 | 1 | Implementada parcialmente | Evoluir para Cockpit Preditivo completo (P10/P50/P90), Simulador What-If, calibração histórica (MAPE), snapshots automáticos e indicadores reais sem campos nulos silenciosos. |
| **P06 · Inteligência Artificial** | `/app/intelligence`, `/app/intelligence/elite-agent`, `/app/copiloto_ia`, `/app/signals-risks`, `/app/knowledge`, `/app/sdr-diagnostic` | 2 | 2 | 1 | 2 | 2 | 1 | Implementada parcialmente | Wiring completo de `copiloto-ia` na rota `/app/copiloto_ia`; HITL (`AIPendingAction`) com gestão de conflitos; quotas FinOps (80%/100%); guardrails, RAG (Qdrant/pgvector), evals e observabilidade sobre `SwarmAuditLog`. |
| **P07 · Automação e Conectividade** | `/app/automations`, `/app/integrations`, `/app/bitrix` | 2 | 2 | 2 | 2 | 2 | 1 | Implementada parcialmente | Worker inbound de e-mail completo; pausa automática de cadência por resposta; OAuth seguro nos conectores externos (substituir stubs HubSpot/Pipedrive/RD/Monday); DLQ e idempotência end-to-end. |
| **P08 · Engajamento Comercial** | `/app/voice-hub`, `/app/dialer`, `/app/outbound/*`, `/app/calendar`, `/book/:slug` | 1 | 1 | 0 | 1 | 1 | 0 | **Bloqueada** (503 `MODULE_NOT_READY`) | Destravar `/api/voice-hub`, `/api/outbound` e `/api/dialer-3cx` somente após comprovar STT, diarização, sentimento, transferência real, WhatsApp, SLA de primeiro contato, PII, consentimento e retenção. |
| **M09 · Admin & Operations** | `/app/settings`, `/app/settings_*`, `/app/team`, `/app/usage`, `/app/module-access`, `/app/notifications`, `/setup` | 2 | 2 | 2 | 2 | 2 | 1 | Operacional e aguardando homologação | Enforcement real das preferências de pilar (`settings_*`) nos módulos consumidores; entitlements de módulos; billing; backup/restore/rollback comprovados. |
| **M10 · Mobile & Field Sales** | `/api/mobile/*`, `android/`, `ios/`, `src/mobile/*` | 0 | 1 | 1 | 1 | 1 | 0 | Implementada parcialmente | Criar Cockpit Web `/app/field-sales`, roteiro de visitas, geolocalização (LGPD), check-in, gravações sincronizadas; corrigir `SQ100-03` (`/api/crm360/*` → `/api/crm/*`); validar logout, telemetria e Capacitor Android/iOS. |
| **M11 · Social Selling** | `/social-selling`, `/api/social-selling` | 1 | 2 | 1 | 2 | 1 | 0 | Implementada parcialmente / Legada | Eliminar iframes legados (`public/tools/social-selling/*.html`) com componentes React nativos; persistência multi-tenant; Social Listening, calendário editorial, pipeline social e conversão em leads. |

---

## 4. Inventário Completo das Funcionalidades (Campos Obrigatórios Consolidados)

> **Nota de estrutura:** Todas as funcionalidades mapeadas possuem os 28 atributos obrigatórios preenchidos abaixo. Campos transversais idênticos por módulo (Responsável de Squad, Branch/SHA de referência e Critérios de Aceite base) são herdados da matriz de módulo quando não houver exceção específica, evitando duplicação artificial.

**Base de referência padrão:** `origin/main` @ `9dbb4445c9` (com deltas apontados para `integracao/onda-8` @ `564844ee44` e `fb6d5f201e`).

### Hub Central (Transversal)
1. **`HUB-01` · Command Center (`/app`, `/app/dashboard`)** — Objetivo: visão executiva do funil e atalhos por cargo. Público: todos os perfis. Jornada: Login → `/app` → leitura de KPIs e navegação. Resultado/Aceite: KPIs reais sem mock, tempo < 1s. Front: `AdaptiveDashboard.tsx`. Back/API: `/api/analytics/overview`, `/api/workspace/me`. DB/Persistência: Prisma (`Lead`, `Deal`). Integrações: SSE. Seg/RBAC/RLS: JWT + `requireTenant`. A11y/Resp/Perf: WCAG AA pendente auditoria final. Testes: E2E `visual.spec.ts`. Wiring: completo. Evidências: `origin/main`. Resp: Squad 30 (31 Noa / 38 Nara). Dep: P01/P04. Pendências: unificar home com Workspace/CentralModulesHome. **Classificação:** `Operacional e aguardando homologação`.
2. **`HUB-02` · Meu Espaço por Cargo (`/app/workspace`)** — Objetivo: workspace adaptativo por `JobRole`. Público: SDR/Closer/Gestor. Jornada: `/app/workspace` → execução de widgets do cargo. Front: `WorkspaceHome.tsx`, `WorkspaceRenderer.tsx`. Back/API: `/api/workspace/me`, `/api/job-roles`. DB: `JobRole`, `WorkspaceConfig`. Wiring: parcial (`PlaceholderWidget` para widgets sem registro). Testes: `workspace.spec.ts`. Resp: Squad 30 (31/32). Pendências: remover `PlaceholderWidget`. **Classificação:** `Implementada parcialmente`.
3. **`HUB-03` · Central de Módulos Piloto (`CentralModulesHome`)** — Objetivo: tela piloto da Identidade Unificada (Aurora Glass v3.2). Público: todos. Front: `CentralModulesHomeViews.tsx`. Testes: `CentralModulesHomeViews.a11y.test.tsx`. Resp: Squad 30 (33 Célia). Pendências: aprovação visual Etapa 04. **Classificação:** `Operacional e aguardando homologação`.

### P01 — Hub Comercial (Squad 40 · Ravi)
4. **`P01-01` · Pipeline Kanban Interativo (`/app/crm`)** — Objetivo: gestão visual de leads e negócios por estágio. Público: SDR, Closer, Gestor. Jornada: `JOR-07`. Aceite: `AC-HUB-001` (<250ms, evento emitido, máquina de estados válida). Front: `CrmBoard.tsx`, `KanbanBoard.tsx`. Back/API: `/api/leads`, `/api/crm/*`, `/api/crm/saved-views`. DB/Persistência: `Lead`, `CrmPipeline`, `CrmPipelineStage` (Prisma + SSE). Seg/RBAC/RLS: JWT + `requireTenant` + RLS. Testes: `KanbanBoard.onda3.test.tsx`, `crm-stage-transitions.test.ts` (Onda 8), `useCrmBoardUrlParams`. Pendências: integrar `SQ100-01` (`fb6d5f201e`), a11y drag&drop, reconciliar máquina de estados. **Classificação:** `Operacional e aguardando homologação`.
5. **`P01-02` · Criação Manual de Lead e Negócio (`/app/crm`, `/app/crm360`)** — Objetivo: cadastro manual validado com `organizationId` e contato. Aceite: `AC-HUB-003`. Front: modais de criação em `CrmBoard`/`CrmOverview`. Back/API: `POST /api/leads`, `POST /api/crm/convert`. DB: `Lead`, `Contact`, `Company`. Testes: `crm-stage-transitions.test.ts` (Onda 8). Pendências: validar campos obrigatórios e `SQ100-04` (`pipelineId=null`). **Classificação:** `Operacional e aguardando homologação`.
6. **`P01-03` · Gestão 360° de Negócios (`/app/crm360`)** — Objetivo: cockpit de deals e conversão. Front: `CrmOverview.tsx`. Back/API: `/api/crm/*`. DB: `Lead`, `Deal`. Testes: `crm360-proposta.spec.ts`, `PrismaCrm360Repository.stageTransitions.test.ts`. Pendências: `SQ100-04` (`getBoardLeads`). **Classificação:** `Operacional e aguardando homologação`.
7. **`P01-04` · Empresas & Deduplicação (`/app/companies`)** — Objetivo: cadastro de contas com dedup de CNPJ. Front: `CompanyList.tsx`. Back/API: `/api/companies`, `/api/companies/dedup`. DB: `Company`. Testes: `contact-company-forms.spec.ts`, `dedup.service.test.ts`. Pendências: visibilidade de merge na UI. **Classificação:** `Operacional e aguardando homologação`.
8. **`P01-05` · Contatos & Decisores (`/app/contacts`)** — Objetivo: gestão de decisores e notas/anexos. Front: `ContactList.tsx`. Back/API: `/api/contacts`, `/api/contacts/:id/notes`. DB: `Contact`, `Note`. Testes: `PrismaContactRepository.test.ts`. Pendências: remover duplicidade de item na Sidebar (Contatos vs Decisores). **Classificação:** `Operacional e aguardando homologação`.
9. **`P01-06` · Propostas Comerciais & Comparação (`/app/propostas`)** — Objetivo: criação, alçada de desconto (10%/20%) e comparação de propostas com link público. Jornada: `JOR-08`. Aceite: `AC-HUB-002`. Front: `PropostasList.tsx`. Back/API: `/api/crm`, `/api/public/proposals`. DB: `Proposal`, `ProposalItem`. Testes: `crm360-proposta.spec.ts`. Pendências: comparação lado a lado e E2E de aceite público. **Classificação:** `Implementada parcialmente`.
10. **`P01-07` · Tarefas & Atividades (`/app/activities`)** — Objetivo: CRUD de atividades comerciais. Front: `ActivityList.tsx`. Back/API: `/api/activities`. DB: `Activity`. Testes: `activityDate.test.ts`, `activityTenantAndDate.test.ts`. Pendências: testes E2E dedicados. **Classificação:** `Operacional e aguardando homologação`.

### P02 — Inteligência de Mercado (Squad 40/50 · Amon/Atlas)
11. **`P02-01` · ProspectingHub Multi-Fonte (`/app/prospect`)** — Objetivo: descoberta e enriquecimento (CNPJ, Apollo, Hunter, etc.). Jornada: `JOR-02`. Aceite: `AC-MKT-001`. Front: `ProspectingHub.tsx`. Back/API: `/api/prospecting`, `/api/prospecting/tools`. DB: `ProspectAccount`, `EnrichmentLog`. Seg: proteção SSRF + RLS. Testes: `prospecting-turbo-api.spec.ts`, `prospecting-rls.test.ts`. Pendências: transparência de fontes e auditoria final de ledger transacional de créditos. **Classificação:** `Operacional e aguardando homologação`.
12. **`P02-02` · Prospecção Inteligente (`/app/prospect/inteligente`)** — Objetivo: busca de prospects por ICP com provedores reais. Front: `ProspeccaoInteligenteHub.tsx`. Back/API: `/api/prospecting/providers`, `/api/contacts`, `/api/companies`. Pendências: validar fluxo completo de promoção para CRM. **Classificação:** `Operacional e aguardando homologação`.
13. **`P02-03` · Pesquisa & Sinais de Mercado (`/app/market-intelligence`, `/hub`)** — Objetivo: LDR e sinais de mercado por conta. Front: `Ldr.tsx`, `InteligenciaMercadoHub.tsx`. Back/API: `/api/market-intelligence/*`. Testes: `accountIntelligence.routes.contract.test.ts`. Pendências: mover `Ldr.tsx` de `src/pages/` para `features/market-intelligence`. **Classificação:** `Operacional e aguardando homologação`.
14. **`P02-04` · Dossiê 360° de Conta (`/app/market-intelligence/accounts/:id`)** — Objetivo: dossiê em 10 seções com LGPD. Jornada: `JOR-06`. Aceite: `AC-MKT-002`. Front: `Account360.tsx`. Back/API: `/api/market-intelligence/accounts/:id`. Pendências: E2E dedicado. **Classificação:** `Operacional e aguardando homologação`.
15. **`P02-05` · Deck de Aprovação (`/app/market-intelligence/deck`)** — Objetivo: compatibilidade de deep link (redirect para `/app/prospect`). Front: `LeadApprovalDeck.tsx`. **Classificação:** `Implementação legada` (redirect).
16. **`P02-06` · Tarifação & Ledger de Créditos de Enriquecimento** — Objetivo: débito atômico antes de chamada paga. Aceite: `AC-MKT-003`. Back: `EnrichmentLog` / `UsageRecord`. Pendências: comprovar atomicidade transacional e transparência na UI. **Classificação:** `Implementada parcialmente`.

### P03 — Orquestração de Vendas (Squad 40 · Lola/Otto/Dante)
17. **`P03-01` · Motor de Cadências Multicanal (`/app/cadence`)** — Objetivo: sequências com horário comercial, opt-out e auto-stop. Jornada: `JOR-04`. Aceite: `AC-ORQ-001`, `AC-ORQ-002`. Front: `CadenceHub.tsx`. Back/API: `/api/cadence/*`, `cadenceRun.worker.ts`, `businessWindow.ts`. Testes: `cadenceService.test.ts`, `businessWindow.test.ts`, `optOutSubjectCompleteness.test.ts`, `cadence.spec.ts`. Pendências: integração real com 3CX e pause via inbound e-mail. **Classificação:** `Operacional e aguardando homologação`.
18. **`P03-02` · Mesa de Tratamento SDR (`/app/mesa-tratamento`)** — Objetivo: triagem rápida de inbound. Jornada: `JOR-03`. Front: `MesaTratamento.tsx`. Back/API: `/api/mesa-tratamento`. RBAC: `MESA_TRATAMENTO_ROLES`. Pendências: fallback nativo sem Bitrix24. **Classificação:** `Implementada parcialmente`.
19. **`P03-03` · Plano Diário (`/app/daily-plan`)** — Objetivo: lista priorizada do dia. Front: `DailyPlanHub.tsx`. Back/API: `/api/bitrix/daily-plan/*`. Testes: `dailyPlanComplete.test.ts`. Pendências: fallback nativo quando sem Bitrix24. **Classificação:** `Implementada parcialmente`.
20. **`P03-04` · Playbooks, Jornadas, Processos e Roteiros (`/app/playbooks`, `/app/jornadas`, `/app/processos`, `/app/roteiros`)** — Objetivo: gestão de metodologia comercial com persistência e KPIs reais. Front: `PlaybooksHub.tsx`, `JornadasComerciaisHub.tsx`, `ProcessosVendasHub.tsx`, `RoteirosHub.tsx`. Back/API: `/api/sales-orchestration/*`. Pendências: remover qualquer fallback de seed sintético e garantir CRUD + KPIs reais. **Classificação:** `Implementada parcialmente`.
21. **`P03-05` · Roteamento Round-Robin Ponderado** — Objetivo: distribuição equilibrada por carga/peso. Back: `src/features/crm/routing/round-robin.ts`. Testes: `round-robin.unit.test.ts`, `tenant-round-robin.unit.test.ts`. Pendências: wiring completo na UI de configuração e auditoria. **Classificação:** `Implementada sem wiring` (na UI de roteamento).
22. **`P03-06` · Roleplay IA & Academy (`/app/roleplay`, `/app/topic_training`, `/app/chatbook`, `/app/qualification_matrix`, `/app/objections_matrix`, `/app/editor`)** — Objetivo: capacitação e matrizes de playbook. Jornada: `JOR-19`. Aceite: `AC-ORQ-003`. Back/API: `/api/roleplay`, `/api/playbook/living-playbook`, `/api/knowledge/*`. Pendências: persistência de trilha em `topic_training`, E2E de matrizes e remoção de `roleplay.routes.ts` órfão. **Classificação:** `Implementada parcialmente`.

### P04 — Performance Comercial (Squad 40/30 · Malu/Nara)
23. **`P04-01` · Analytics & Win/Loss (`/app/analytics`, `/app/winloss`)** — Objetivo: 17 relatórios executivos e autópsia de perdas. Jornada: `JOR-13`. Aceite: `AC-PERF-001`, `AC-PERF-002`. Front: `Analytics.tsx`, `WinLossAnalysis.tsx`. Back/API: `/api/analytics/*`. Testes: `k6-analytics-commercial-intelligence.js`. Pendências: gráficos acessíveis (a11y) e consistência temporal entre relatórios. **Classificação:** `Operacional e aguardando homologação`.
24. **`P04-02` · Inteligência Comercial / War Room (`/app/commercial_intelligence`)** — Objetivo: cockpit executivo ADMIN/GESTOR. RBAC: `COMMERCIAL_INTELLIGENCE_ROLES`. Front: `CommercialIntelligenceHub.tsx`. Testes: 22 arquivos de teste. Pendências: validar SSE em tempo real no War Room (`AC-PERF-003`). **Classificação:** `Operacional e aguardando homologação`.
25. **`P04-03` · Relatórios Avançados IA (`/app/reports`)** — Objetivo: resumos executivos gerados por IA. Front: `ReportsHub.tsx`. Pendências: eliminar dados simulados e garantir ancoragem em valores reais de Deal. **Classificação:** `Implementada parcialmente`.
26. **`P04-04` · Gamificação & Ranking (`/app/gamification`)** — Objetivo: ranking e pontuação comercial. Back/API: `/api/gamification`. Pendências: auditoria de dados reais e a11y de gráficos. **Classificação:** `Operacional e aguardando homologação`.

### P05 — Previsibilidade Comercial (Squad 40 · Sofia)
27. **`P05-01` · Forecast, Metas e Pipeline Ponderado (`/app/forecast`, `/app/metas`, `/app/pipeline_ponderado`)** — Objetivo: previsão de receita, metas e pipeline ponderado por saúde. Jornada: `JOR-12`. Aceite: `AC-PREV-001`..`003`. Front: `ForecastHub.tsx`, `MetasHub.tsx`, `PipelinePonderadoHub.tsx`. Back/API: `/api/predictability/*` + `forecastGoal.ts`. Testes: `forecastGoal.test.ts`. Pendências: implementar Cockpit Preditivo P10/P50/P90, Simulador What-If, calibração histórica (MAPE) e snapshots semanais completos. **Classificação:** `Implementada parcialmente`.

### P06 — Inteligência Artificial (Squad 70 · Orion/Clara/Ada/Numa/Luca/Gaia/Oz/Mina)
28. **`P06-01` · Hub de IA & Agentes (`/app/intelligence`, `/app/signals-risks`, `/app/sdr-diagnostic`)** — Objetivo: orquestração dos 15 agentes nativos. Jornada: `JOR-18`. Front: `IntelligenceHub.tsx`, `SdrDiagnosticHub` (ex-`JoaoReisDiagnosticHub`). Back/API: `/api/agents`, `/api/agent-builder`, `/api/capabilities`, `/api/role-supervisor`, `/api/agent-bus`, `/api/memory`. DB: `SwarmAuditLog` (migration `20261120120000`). Pendências: remover simulação `runSimulation` do `SwarmDashboard`, renomear `JoaoReisDiagnosticHub`, wiring completo de HITL e gestão de conflitos. **Classificação:** `Implementada parcialmente`.
29. **`P06-02` · Next Best Action & Copiloto IA (`/app/intelligence/elite-agent`, `/app/copiloto_ia`)** — Objetivo: Copiloto contextual e NBA por lead. Front: `EliteCommercialAgentWorkspace.tsx` (rota `/app/copiloto_ia` ainda é alias). Back/API: `src/features/copiloto-ia/*`, `/api/commercial-agent`. Testes: `nextBestAction.unit.test.ts`, `elite-commercial-agent-nba.spec.ts`. Pendências: dar UI dedicada à feature `copiloto-ia` na rota `/app/copiloto_ia` (wiring). **Classificação:** `Implementada sem wiring` (UI dedicada).
30. **`P06-03` · Base de Conhecimento RAG (`/app/knowledge`)** — Objetivo: ingestão e busca vetorial com citação de fontes. Aceite: `AC-IA-002`. Front: `Base.tsx`. Back/API: `/api/knowledge/*`. Pendências: fallback explícito quando Qdrant/pgvector indisponível, status de ingestão, evals (Promptfoo/Ragas) e guardrails/quotas FinOps (80%/100%). **Classificação:** `Implementada parcialmente`.

### P07 — Automação e Conectividade (Squad 20/50 · Dex/Atlas/Ícaro)
31. **`P07-01` · Motor de Automações & Dry-Run (`/app/automations`)** — Objetivo: regras event-driven com idempotência e dry-run. Jornada: `JOR-17`. Aceite: `AC-AUT-001`, `AC-AUT-003`. Front: `Automations.tsx`. Back/API: `/api/automations`. Pendências: validar DLQ e replay em carga. **Classificação:** `Operacional e aguardando homologação`.
32. **`P07-02` · Central de Integrações & Bitrix24 (`/app/integrations`, `/app/bitrix`)** — Objetivo: sync Bitrix24 (2 req/s), Stripe, Omie, Slack, Google, E-mail, WhatsApp, CRMs externos. Jornada: `JOR-16`. Aceite: `AC-AUT-002`. Front: `Integrations.tsx`, `BitrixGuideHub.tsx`. Back/API: `/api/bitrix/*`, `/api/integrations/*`, `/api/google/*`. Pendências: implementar worker inbound de e-mail completo com pausa automática de cadência por resposta; substituir stubs de HubSpot/Pipedrive/RD Station/Monday (`client_id=STUB`) ou ocultá-los com flag explícita. **Classificação:** `Implementada parcialmente`.

### P08 — Engajamento Comercial (Squad 60 · Aurora/Nando/Sol/Lira/Tito/Lena)
33. **`P08-01` · Voice Hub Studio (`/app/voice-hub`, `/api/voice-hub`)** — Objetivo: softphone WebRTC, STT, diarização, sentimento, gravação AES-256. Jornada: `JOR-05`. Aceite: `AC-ENG-001`. Back/API: **BLOQUEADO em `503 MODULE_NOT_READY`** (`unavailableLegacyModule('voice-hub')`). Pendências: wiring seguro por tenant, comprovação de STT/diarização/sentimento, transferência real, PII, consentimento e retenção antes de remover 503. **Classificação:** `Bloqueada`.
34. **`P08-02` · Outbound Legacy (`/app/outbound/*`, `/api/outbound`)** — Objetivo: campanhas outbound legadas. Back/API: **BLOQUEADO em `503 MODULE_NOT_READY`** (`unavailableLegacyModule('outbound')`). Pendências: migrar ou aposentar endpoints não montados (`/api/campaigns`, `/api/db`, Ollama local). **Classificação:** `Bloqueada` / `Implementação legada`.
35. **`P08-03` · Discador 3CX (`/app/dialer`, `/api/dialer-3cx`)** — Objetivo: discador integrado 3CX + supressão Não Perturbe. Aceite: `AC-ENG-002`. Back/API: `/api/dialer-3cx` **BLOQUEADO em `503 MODULE_NOT_READY`**, enquanto `/api/integrations/3cx` existe parcialmente. Pendências: comprovar transferência de chamadas, opt-out e isolamento multi-tenant. **Classificação:** `Bloqueada`.
36. **`P08-04` · Calendário & Booking Público (`/app/calendar`, `/book/:slug`)** — Objetivo: agenda comercial e agendamento público sem double-booking. Aceite: `AC-ENG-003`. Front: `Calendar.tsx`, `PublicBookingPage.tsx`. Back/API: `/api/calendar/booking-links`, `/api/calendar/book`. Pendências: E2E de double-booking e escopo Google Calendar. **Classificação:** `Operacional e aguardando homologação`.

### M09 — Admin & Operations (Squad 20/90 · Sudo/Hélio/Rocco/Nera/Íris)
37. **`M09-01` · Ajustes por Pilar (`/app/settings_*`, 8 rotas)** — Objetivo: governança de parâmetros por módulo. Front: `PillarSettingsPlaceholder.tsx` + `PillarToolsForms.tsx`. Back/API: `/api/settings/pillars`. Pendências: garantir **enforcement real** das preferências salvas nos módulos consumidores. **Classificação:** `Operacional e aguardando homologação`.
38. **`M09-02` · Onboarding & Entitlements de Módulos (`/setup`, `/app/module-access`)** — Objetivo: ativação modular por organização. Aceite: `AC-ADM-002`. Front: `SetupWizard.tsx`, `ModuleAccessAdmin.tsx`. Back/API: `/api/organization-modules`, `/api/module-access`. Pendências: validar gate 403 em módulos não contratados. **Classificação:** `Operacional e aguardando homologação`.
39. **`M09-03` · Equipe, Consumo/Billing, Notificações & LGPD (`/app/team`, `/app/usage`, `/app/notifications`, `/app/settings`, `/privacidade/dsr/*`)** — Objetivo: RBAC, ledger de consumo IA, notificações SSE, portal DSR/LGPD. Aceite: `AC-ADM-001`, `AC-ADM-003`. Back/API: `/api/team`, `/api/lgpd`, `/api/public/data-subject-requests`, `/api/notifications`, `/api/integrations/stripe`. Pendências: alinhar divergência RBAC em `/app/usage` (ADMIN vs ADMIN+GESTOR), backup/restore/rollback comprovados. **Classificação:** `Operacional e aguardando homologação`.

### M10 — Mobile & Field Sales (Squad 80 · Navi/Enzo/Davi/Ceci/Pia/Bóris)
40. **`M10-01` · App Mobile Capacitor (Android/iOS), Offline Sync & Deep Links** — Objetivo: operação offline-first, gravação de campo, biometria e deep links. Jornada: `JOR-14`. Aceite: `AC-MOB-001`..`003`. Front/Mobile: `src/mobile/*`, `android/`, `ios/`. Back/API: `/api/mobile/*`. Testes: `deeplinksHandler.test.ts`, `onda3MobileSquad80.test.ts`. Pendências: corrigir `SQ100-03` (`/api/crm360/*` → `/api/crm/*`), validar logout completo, telemetria e builds Android/iOS Capacitor. **Classificação:** `Implementada parcialmente`.
41. **`M10-02` · Cockpit Web Field Sales (`/app/field-sales`)** — Objetivo: cockpit web de visitas em campo, roteiro de visitas, check-in, geolocalização (com minimização e consentimento LGPD) e gravações sincronizadas. **Classificação:** `Planejada` / `Não implementada`.

### M11 — Social Selling (Squad 40/50 · Nexus Social)
42. **`M11-01` · Hub de Social Selling & Gerador de Abordagens (`/social-selling`)** — Objetivo: geração de abordagens, social listening, calendário editorial, pipeline social e conversão em leads. Jornada: `JOR-15`. Aceite: `AC-SOC-001`..`003`. Front: `SocialSellingHub.tsx`, `ApproachGeneratorCard.tsx` (ainda embute **iframes legados** em `public/tools/social-selling/*.html`). Back/API: `/api/social-selling/*`, `PrismaSocialSellingRepository.ts`. Testes: `socialInteraction.service.test.ts`. Pendências: substituir os 3 iframes legados por componentes React nativos com persistência multi-tenant e integrações autorizadas. **Classificação:** `Implementação legada` (parcial na UI; backend nativo existente).

---

## 5. Matrizes Transversais Obrigatórias

### 5.1 Matriz de Bloqueadores Ativos (Destravamento Controlado)
1. **Gates `503 MODULE_NOT_READY`** (`src/bootstrap/legacyModuleGate.ts`): `/api/voice-hub`, `/api/outbound`, `/api/dialer-3cx`. **Regra:** NÃO remover a proteção até comprovar implementação funcional, dependências, auth, RBAC, tenant isolation, persistência, tratamento de erros, resiliência, contratos OpenAPI, testes positivos/negativos, integração UI e auditoria independente.
2. **Divergência de Bases Git**: `HEAD` local (`8b4d92729e`) está 1.173 commits atrás de `origin/main` (`9dbb4445c9`).
3. **Working Tree Sujo na Principal**: Aurora Glass v3.0/v3.1 + 23 arquivos V2 untracked misturados com outros arquivos em `D:\Github\Birthub-360`.
4. **Google Drive Inacessível**: Plugins `gdrive`/`gdocs`/`gsheets` desconectados.
5. **Pendências SQ100**: `SQ100-01` (não mergeado), `SQ100-03` (`/api/crm360/*` no mobile), `SQ100-04` (`pipelineId=null`), `SQ100-05` (`roster.json`).

### 5.2 Inventário de Funcionalidades Sem Wiring ou Parciais
- `src/features/copiloto-ia` vs rota `/app/copiloto_ia` (aponta para `EliteCommercialAgentWorkspace`).
- `src/features/crm/routing/round-robin.ts` (sem UI completa de configuração/ativação no fluxo de roteamento).
- `src/features/hub/` (6 arquivos sem rota ativa — `/hub` redireciona para `/app`).
- `src/mobile/index.ts` (`CRM360_PARITY_ENDPOINT_MAP` apontando para `/api/crm360/*` em vez de `/api/crm/*`).

### 5.3 Inventário de Interfaces Estáticas, Simuladas e Legadas
- **Iframes legados em M11**: `public/tools/social-selling/Motor de Social Selling.html`, `Pipeline Tracker.html` e kit LinkedIn em `SocialSellingHub.tsx`.
- **Stubs de CRM externo em P07**: HubSpot, Pipedrive, RD Station, Monday (`client_id=STUB` em `Integrations.tsx`).
- **Widget placeholder no Hub Central**: `WorkspaceRenderer.tsx` (`PlaceholderWidget` para widgets sem registro).
- **Simulação em P06**: `SwarmDashboard` (`runSimulation`).
- **Módulos travados em P08/P02**: `OutboundApp` (`/app/outbound/*`), `VoiceStudio` (`/app/voice-hub`), `DialerFrontend` (`/app/dialer`).

### 5.4 Matriz de Segurança, Tenancy, RBAC e LGPD
- **Isolamento Multi-Tenant:** `requireTenant` + `src/lib/tenant-prisma.ts` + scripts `check-rls-coverage.ts`.
- **Auditoria Imutável:** `SwarmAuditLog` (migration `20261120120000`) + `AuditLog` append-only (fix de cleanup em `integracao/onda-8` e `fix_remote_gates_squad100`).
- **Pontos de Atenção Obrigatórios:**
  - Proibir bypass TLS em produção/staging (D3).
  - Validar retenção de IP, UserAgent e gravações de voz com DPO/Jurídico (D3).
  - Minimização e consentimento de geolocalização em `/app/field-sales` (D2).
  - Alinhar RBAC divergente em `/app/usage` (Front `ADMIN` vs Back `ADMIN + GESTOR`).
  - Validar proteção SSRF e débito atômico de créditos em P02.
