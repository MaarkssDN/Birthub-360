# 00 — Conferência do Estado Real, Reconciliação Histórica e Governança Executiva

**Data da conferência:** 2026-11-27  
**Status global:** **NO-GO GLOBAL MANTIDO** (nenhuma implementação, build pesado, merge, push, deploy ou exclusão executada nesta etapa)  
**Coordenação:** Agente 00 (Astra) · **Auditoria independente requerida:** Agente 09 (Silas) + Squad AUD

---

## 1. Veredicto da Conferência Obrigatória

**O diagnóstico anterior baseado na branch `feat/squad-100-criacao-20261125` (`8b4d92729e`) ou no `MAPA-MODULOS.md` (`33edc320f0e6`, 2026-10-10) NÃO corresponde ao último estado da plataforma.**

A branch remota canônica `origin/main` está no commit **`9dbb4445c96c4f2a338180ac75942f8e2f0c5e58`**, o que representa **1.173 commits à frente** (em histórico não contido) de `feat/squad-100-criacao-20261125` (`8b4d92729e`), enquanto `feat/squad-100-criacao-20261125` tem apenas **9 commits locais** de criação/piloto do Squad 100.

### 1.1 Mapa de Referências Verificadas (Git & GitHub)

| Referência | Localização | SHA / Estado | Relação com `origin/main` | Achado Principal |
| :--- | :--- | :--- | :--- | :--- |
| **`origin/main`** | Remoto (`MaarkssDN/Birthub-360`) | `9dbb4445c9` | Base canônica atual | Inclui Onda 7 (PR #541), Onda 3 (`integracao/onda-3-dem20261123` PR #544), `ForecastHub`/`MetasHub`/`PipelinePonderadoHub` com API real, `PillarSettingsPlaceholder` com `/api/settings/pillars`, `/api/organization-modules` montado, `CentralModulesHomeViews`, `copiloto-ia`, `dedup.service`, `round-robin.ts`, `SwarmAuditLog` migration. |
| **`feat/squad-100-criacao-20261125`** | Local (`HEAD` atual) | `8b4d92729e` | **1.173 commits atrás** de `origin/main` (+9 locais) | Referência histórica da criação/piloto do Squad 100. Working tree local contém modificações não-commitadas da Aurora Glass v3.0/v3.1 + 23 arquivos untracked da Frente V2.1 + handoffs. |
| **`integracao/onda-conclusao-11-modulos`** | Local (já existente) | `8b4d92729e` | Aponta para o mesmo SHA histórico de `HEAD` | **Já existe localmente** apontando para `8b4d92729e`. Não deve ser usada como base sem reconciliação com `origin/main` / `integracao/onda-8`. |
| **`integracao/onda-8`** | Local | `564844ee44` | **4 commits à frente** de `origin/main` | Contém `feature-flags.ts` resiliente (SSR/WebStorage), E2E `landing-v1-v2-optin.spec.ts`, formatação Biome 2.6.8 em 27 arquivos V2, cleanup `AuditLog` em `prospecting-rls`, contratos cross-funnel `convertLead`, e **parecer APROVADO do Agente 09 (Silas)** para Squad Git. |
| **`integracao/onda-3-dem20261123`** | Local (`c05b219bee`) / Remoto (`14656580bf`) | `14656580bf` (PR #544 MERGED) | Já incorporada em `origin/main` | `c05b219bee` é ancestral; `14656580bf` (`resolveSecureCookiesEnabled`) já está em `origin/main`. |
| **`fix_remote_gates_squad100`** | Local | `d0e031af81` | Baseado em `9a3c2182b2` (anterior a Onda 7/Onda 3) | Contém `fix(ci): saneamento dos gates remotos — sanitizeRequest in-place e cleanup AuditLog` + parecer Silas `parecer-09-saneamento-gates-remotos-squad100.md`. |
| **`agente/33-componentes-base`** | Local | `64c0a17477` | Baseado em `23f61c3f6b` (Lote 01 WCAG) sobre `9a3c2182b2` | Contém componentes V2 (Lote 02) e validação WCAG 2.2 AA (Lote 01); requer diff por hash contra os 23 arquivos V2 untracked preservados. |
| **PR #545** | GitHub (OPEN) | `agente/04-prospecting-rls-cleanup-auditlog` | 1 arquivo | Remove `DELETE` de `AuditLog` no cleanup `prospecting-rls` — **já endereçado em `integracao/onda-8`**. |
| **PR #546** | GitHub (OPEN) | `agente/94-biome-format-onda7-v2` | 27 arquivos | Aplica Biome 2.6.8 nos arquivos V2 — **já endereçado em `integracao/onda-8`**. |
| **PR #547** | GitHub (OPEN) | `agente/00-audit-errors-birthub-360` | 74 arquivos | Saneamento de tipagem TypeScript, testes unitários e CI (Ondas 1–3). Pendente triagem/reconciliação contra `origin/main`. |
| **PR #549** | GitHub (OPEN) | `agente/00-recuperacao-onda-consolidacao-20261124` | 63 arquivos (8 commits) | Hotspots, testes e exceções (substituiu PR #548 fechado). Pendente auditoria AUD contra `origin/main`. |
| **`BIRTHUB-360-AI-OPERATIONS-CENTER`** | GitHub (`MaarkssDN/BIRTHUB-360-AI-OPERATIONS-CENTER`) | `main` (push em `2026-11-27T13:57:44Z`) | Repositório irmão de governança | Plano de 20 ondas (Ondas 00–15 e 17 concluídas; Onda 16 Git Integration Center e Onda 18 testes em andamento; Onda 19 planejada). Reforça `executorAgentId !== auditorAgentId`, vínculo ao SHA e teto de custo R$ 0,00. |
| **Google Drive** | Pastas `1GQNRJFUxO3WNgct8SChRRJkwnA_vsMAW` e `1DnkwNOnAI2pthtFIPuI2UvHw5dkwjlGR` | **NÃO VERIFICADO (BLOQUEADO)** | Plugins `gdrive`/`gdocs`/`gsheets` não conectados | Conta Google OAuth2 não autenticada nesta sessão (`list_plugin_accounts`). Leitura e integração ao Drive aguardam conexão do plugin pelo usuário. |

---

## 2. Trabalhos Posteriores Identificados & Reconciliação SQ100-01 a SQ100-05

### 2.1 Trabalhos já concluídos em `origin/main` (que invalidam parte do diagnóstico antigo)
1. **Previsibilidade (`ForecastHub`, `MetasHub`, `PipelinePonderadoHub`)**: Deixaram de ser mocks hardcoded; na `origin/main`, consomem `usePredictabilityOverview()` / `predictabilityApi` (P0 #693, PR #697).
2. **Ajustes por Pilar (`PillarSettingsPlaceholder` + `PillarToolsForms`)**: Deixaram de exibir falso sucesso; na `origin/main`, persistem via `pillarSettingsApi` (`/api/settings/pillars`).
3. **Onboarding (`/setup`)**: `/api/organization-modules` está montado em `src/bootstrap/routes.ts` e `SetupWizard.tsx` consome `organizationModulesApi` e `useOrganizationModules()`.
4. **CRM Core (Onda 3)**: `dedup.service.ts`, `round-robin.ts`, `forecastGoal.ts`, `KanbanBoard.tsx` (Onda 3), `PrismaCrm360Repository.stageTransitions.test.ts` e `copiloto-ia` Next Best Action já estão em `origin/main`.
5. **Market Intelligence (`InteligenciaMercadoHub`, `ProspeccaoInteligenteHub`)**: Já consomem API real (`/api/prospecting/providers`, `/api/contacts`, `/api/companies`) com `BlockedState` quando sem fonte configurada.
6. **Home Piloto (`CentralModulesHomeViews`)**: Já presente em `origin/main` com teste `CentralModulesHomeViews.a11y.test.tsx`.
7. **Identidade Unificada (Planejamento)**: Já consolidada em `docs/design/identidade-unificada/` (`00` a `06` + `RELATORIO-EXECUTIVO.html`) e `.agents/handoffs/CONSOLIDACAO-IDENTIDADE-VISUAL-UNIFICADA.md`.

### 2.2 Estado Real dos Itens SQ100-01 a SQ100-05

| Item | Descrição | Estado Reportado no Backlog | Estado Real Verificado em `origin/main` (`9dbb4445c9`) | Ação Necessária |
| :--- | :--- | :--- | :--- | :--- |
| **SQ100-01** | `handleFunnelChange` apagava query params ao alternar funil no board CRM (`useCrmBoardUrlParams.ts`) | Auditado (09) no commit `fb6d5f201e` (vitest 3/3 PASS) | **NÃO MERGEADO** em `origin/main` nem em `integracao/onda-8` (`setSearchParams(next === 'Lead' ? {} : { funnel: next })` ainda ativo). | **Não reimplementar.** Integrar `fb6d5f201e` via cherry-pick/PR pelo Squad GIT após reauditoria na base atual. |
| **SQ100-02** | Deep links mobile `/app/crm/deals` e `/app/crm/leads` apontavam para rotas inexistentes | Diagnosticado | **CONCLUÍDO em `origin/main`** (`src/mobile/deeplinks/handler.ts` usando `ACTIVE_NAV_TABS` com paridade Android/iOS). | Nenhuma reimplementação; apenas validar em homologação mobile. |
| **SQ100-03** | Cliente mobile usa prefixo `/api/crm360/*` enquanto router monta em `/api/crm` (7 endpoints 404) | Diagnosticado (correção reportada em frente paralela) | **AINDA ABERTO em `origin/main`** (`src/mobile/index.ts` ainda declara `CRM360_PARITY_ENDPOINT_MAP` com `/api/crm360/*`). | Localizar commit/worktree da correção reportada antes de reimplementar; se ausente, alinhar `/api/crm` no `mobile/index.ts`. |
| **SQ100-04** | `PrismaCrm360Repository.getBoardLeads` exclui deals com `pipelineId=null` | Diagnosticado | **AINDA ABERTO em `origin/main`** (`getBoardLeads` mantém `...(pipeline ? { pipelineId: pipeline.id } : {})`). | Verificar se há correção em worktree/PR aberto (#547/#549); caso contrário, ajustar query/fallback sem quebrar RLS. |
| **SQ100-05** | Divergência do `.agents/bus/roster.json`: 26 entradas legadas vs 57 com Squad 100 vs 131 agentes oficiais (Squads 10–90 ausentes) | Diagnosticado (decisão pendente do Agente 00) | **ABERTO / PENDENTE DE DECISÃO**: `origin/main` tem **26** entradas; `HEAD` local tem **57** entradas (26 legadas + 31 Squad 100). Squads 10–90 não constam no `roster.json`. | Decisão humana / Agente 00: expandir `roster.json` para os 131 IDs canônicos (mantendo compatibilidade com legados) ou mantê-lo desacoplado como catálogo do Bus. |

---

## 3. Preservação e Consolidação Git (Onda 0 Absorvida)

- **Worktrees:** `git worktree list` registra **151 linhas** (~150 worktrees ativas/históricas). Não foi repetido o inventário completo; apenas deltas verificados.
- **Artefatos de Preservação Confirmados em `D:\PRESERVACAO\`:**
  - `D:\PRESERVACAO\AURORA-GLASS-V3\` (`v3-worktree.patch`, `arquivos/`, `handoff-preservacao.md`, `RESTORE.md`, `MANIFESTO-SHA256.txt` verificado 100%, `RELATORIO-ENCERRAMENTO.txt`).
  - `D:\PRESERVACAO\V2-OUTRA-FRENTE\` (`arquivos/` com 23 arquivos untracked, `MANIFESTO-SHA256.txt` verificado 100%).
  - `D:\PRESERVACAO\CONSOLIDACAO-IDENTIDADE-VISUAL-UNIFICADA.md`
  - `D:\PRESERVACAO\checkout-principal-20261126\`
  - `D:\PRESERVACAO\todas-refs-20261127.bundle`
- **Regra de Base Definitiva:** `integracao/onda-conclusao-11-modulos` já existe localmente apontando para `8b4d92729e` (histórico). A candidata definitiva de integração **não deve partir de `8b4d92729e`**: deve ser definida pela Coordenação Global após:
  1. Integração autorizada de `integracao/onda-8` (`564844ee44`, já aprovada por Silas) sobre `origin/main` (`9dbb4445c9`).
  2. Triagem e reconciliação dos PRs #545, #546 (absorvidos pela Onda 8), #547, #549 e commit `fb6d5f201e` (SQ100-01).

---

## 4. Decisões Executivas Propostas (D1 a D5) e Decisões Humanas Pendentes

### 4.1 Posição sobre D1–D5
- **D1 — Ratificação dos Squads AUD e GIT:** Estrutura documental pronta em `.agents/squads/audit-independent/` e `.agents/squads/git-integration-operations/`. Pendente apenas **ratificação humana dos coordenadores** (propostos: Agente 01 Ória para AUD; Agente 94 Tess para GIT). Regra inegociável: `executorAgentId !== auditorAgentId`.
- **D2 — Mobile & Field Sales (`/app/field-sales`):** Incorporar ao escopo de M10 o Cockpit Web `/app/field-sales`, roteiro de visitas, check-in, gravações sincronizadas e geolocalização com minimização de dados, consentimento explícito e finalidade LGPD.
- **D3 — SwarmAuditLog e TLS:** `SwarmAuditLog` já possui migration em `origin/main` (`20261120120000_swarm_audit_log`). Proibir qualquer bypass TLS (`NODE_TLS_REJECT_UNAUTHORIZED=0` etc.) em staging/produção. Submeter retenção de IP, UserAgent e gravações de voz à validação jurídica/DPO (Agente 07 Íris + Agente 08 Dora) antes da homologação.
- **D4 — FinOps e Planos Comerciais:** Planejar quotas por tenant, alerta em 80%, corte/degradação elegante em 100%, ledger transparente e auditoria de consumo. Proibido alterar preços, planos ou entitlements sem aprovação explícita de produto.
- **D5 — Mobilização dos Agentes:** **Não iniciar o enxame agora.** Diferenciar claramente:
  - **131 agentes documentados** (`AGENTS.md` §3) + **20 células funcionais** (AUD-01..10, GIT-01..10) + **168 arquivos de prompt** em `.agents/prompts/`.
  - **57 agentes no Bus local** (`HEAD` `roster.json`) / **26 no Bus da `origin/main`** — Squads 10–90 não registrados no Bus.
  - Limite máximo de **8 workers simultâneos** somente com comprovação prévia de independência de worktree, `node_modules`, portas, schemas/DB e ownership.

### 4.2 Decisões Humanas Pendentes (Aguardando Autorização)
1. **Ratificação dos Coordenadores:** Confirmar Agente 01 (Ória) no Squad AUD e Agente 94 (Tess) no Squad GIT.
2. **Candidata Base de Integração:** Autorizar o Squad GIT a integrar `integracao/onda-8` (`564844ee44`) sobre `origin/main` (`9dbb4445c9`) como nova base limpa para a conclusão dos 11 módulos (em vez da `integracao/onda-conclusao-11-modulos` local em `8b4d92729e`).
3. **Destinos dos PRs Abertos:** Autorizar fechamento por absorção de #545 e #546 (se Onda 8 entrar) e auditoria AUD de #547, #549 e `fb6d5f201e` (SQ100-01).
4. **SQ100-05 (`roster.json`):** Decidir entre expandir `roster.json` para os 131 agentes oficiais ou mantê-lo formalmente como catálogo parcial do Bus.
5. **Conexão Google Drive:** Conectar o plugin `gdrive`/`gdocs` via Plugins Manager para sincronizar os entregáveis nas duas pastas oficiais do Drive.
6. **Decisões Visuais D-01 a D-08:** Responder às 8 decisões registradas em `docs/design/identidade-unificada/06-DECISOES-PENDENTES.md` (worktree exclusiva Aurora, destino V2, namespace de flags `design.*`, reconciliação `agente/33-componentes-base`).
7. **Retenção Jurídica/LGPD (D3):** Aprovar prazos formais de retenção para IP, UserAgent e gravações de áudio/voz.
8. **Checkpoint Comercial (D4):** Aprovar política de quotas (80%/100%) sem alteração de planos/preços.
