# Relatório — Agente 119 · Renata (Investigador, Célula 07)

- **ID/papel assumido:** 119 — Renata, Especialista em Diagnóstico de Frontend (Célula 07 · Investigador, Squad 100)
- **Missão:** Reteste operacional da MISSÃO 001, ressalva A-3 do parecer de auditoria 000.5 (`.agents/reviews/parecer-missao-0005-squad-100-criacao-75c5ac65-09.md`)
- **Branch/SHA base:** `feat/squad-100-criacao-20261125` (worktree `D:\Github\Birthub-360`); HEAD `94fa43819d` + alterações não commitadas de terceiros no worktree
- **Data:** 2026-11-25
- **Escopo:** somente diagnóstico/leitura. Nenhum código de produção alterado; nenhum commit realizado.

---

## 1. Achado A — Deep links `/app/crm/deals` e `/app/crm/leads` apontam para rotas inexistentes

**Veredito: CONFIRMADO (com nuance importante — o módulo é código morto no bundle web).**

Evidências:

- `src/mobile/deeplinks/handler.ts:9-10` — mapa fixo `ALLOWED_DEEP_LINK_HOSTS` mapeia `leads → '/app/crm/leads'` e `deals → '/app/crm/deals'`.
- `src/components/layout/AppLayout.tsx:423-424` — as únicas rotas CRM filhas de `/app/*` são `path="crm"` (exata, renderiza `CrmBoard`) e `path="crm360"`. **Não existe** `crm/leads`, `crm/deals` nem `crm/*` com splat.
- `src/components/layout/AppLayout.tsx:647` — `<Route path="*" element={<Navigate to="/app" replace />} />`: qualquer deep link `/app/crm/leads` ou `/app/crm/deals` cai no catch-all e é redirecionado silenciosamente para `/app` (home), perdendo o destino.
- `src/App.tsx:173-181` — `/app/*` delega a `AppLayout`; não há rota `/app/crm/deals` em nível superior.
- **Nuance (agravante e atenuante ao mesmo tempo):** `src/mobile/deeplinks/handler.ts` e `src/mobile/index.ts` **não são importados por nenhum arquivo de produção** — busca em `src/**` só retorna referências em `tests/unit/mobile/deeplinksHandler.test.ts` e `tests/unit/mobile/onda3MobileSquad80.test.ts`. Não há listener `App.addListener('appUrlOpen')`/`@capacitor/app` em `src/**` (grep sem resultado). A resolução real de deep links no app mobile é **nativa**: `android/app/src/main/java/br/com/birthhub360/prospector/MainActivity.java` e `ios/App/App/Info.plist`/`SceneDelegate.swift` implementam o contrato novo `birthhub360://<tab>` → `/app/<tab>` (ver `AndroidManifest.xml:32-59`, que declara explicitamente `birthhub360://<destino>` onde destino é um TabType válido).
- Contrato novo já testado (TDD pendente): `tests/unit/mobile/deeplinksHandler.test.ts` (arquivo **untracked**, não está no HEAD) espera `birthhub360://crm → /app/crm`, validação contra `ACTIVE_NAV_TABS` (`src/lib/navigationBus.ts:94`) e rejeição do scheme antigo `birthhub://`. O handler atual (`handler.ts:25` checa `parsed.protocol === 'birthhub:'`) **não implementa esse contrato** — o teste falharia contra o código atual. Há parecer de review `.agents/reviews/squad-80-84-pia-deeplinks-20261124.md` relacionado (trabalho do Agente 84/Pia em andamento).
- Nenhum código de produção gera links frontend para `/app/crm/leads` ou `/app/crm/deals` (grep em `src/**`: os únicos matches de `crm/leads`/`crm/deals` são rotas de API `/api/crm/...`, não rotas de UI). Todos os links reais apontam para `/app/crm` (`src/components/layout/moduleRegistry.ts:135`, `src/components/onboarding/firstSteps.ts:15`).

**Conclusão:** o defeito existe no código-fonte (mapa de deep links gera destinos inexistentes que caem no catch-all), mas hoje é **latente/código morto** — o caminho real de deep links é nativo e usa o contrato `birthhub360://<tab>` → `/app/<tab>`, que nunca produz `/app/crm/leads`. Risco residual: se o handler JS for conectado no futuro (ou se o teste untracked for mergeado sem o fix do handler), os destinos quebrados voltam a existir. Recomendado: alinhar `handler.ts` ao contrato novo validado por `ACTIVE_NAV_TABS` (trabalho já em curso do Squad 80/Agente 84) ou remover o mapa fixo obsoleto.

## 2. Achado B — Endpoint `/api/crm/deals/pipeline` (e demais endpoints do parity client) inexistente

**Veredito: CONFIRMADO — e é pior que o relatado: a base inteira `/api/crm360/*` está errada.**

Evidências:

- `src/mobile/index.ts:1-9` — `CRM360_PARITY_ENDPOINT_MAP` define 7 endpoints sob `/api/crm360/...`, incluindo `dealsPipeline: '/api/crm360/deals/pipeline'`.
- `src/bootstrap/routes.ts:111` — o router real é montado em **`/api/crm`** (`app.use('/api/crm', authenticateToken, requireTenant, crm360Routes)`), não `/api/crm360`. Ou seja, **todos** os 7 paths do mapa retornariam 404 por prefixo errado, não apenas `deals/pipeline`.
- `src/features/crm360/routes/crm360.routes.ts` — rotas reais: `/overview` (l.19), `/pipelines` (l.23), `/board` (l.27), `/records/:id/stage` (l.31), `/leads/:id/convert` (l.36), `/products` (l.40,44), `/deals` (l.49), `/deals/:leadId/items` GET/POST/DELETE (l.53-64), `/documents*` (l.66-109). **Não existe** `/deals/pipeline`, nem `/leads/:leadId`, `/leads/:leadId/timeline`, `/leads/:leadId/health-score`, `/activities`, `/inbox` — 6 dos 7 endpoints do mapa não têm rota correspondente nem com o prefixo correto.
- `src/features/crm360/crm360.api.ts:39-66` — o cliente web real usa `/api/crm/documents`, `/api/crm/products` etc., confirmando o mount `/api/crm`.
- `src/mobile/index.ts` (`MobileCrm360ParityClient`) **também é código morto**: nenhum import em `src/**` fora de testes; o transporte `MobileHttpTransportPort` não tem implementação wired.

**Conclusão:** CONFIRMADO. O endpoint `/api/crm360/deals/pipeline` é duplamente inexistente (prefixo `/api/crm360` não montado + sub-rota `/deals/pipeline` inexistente). Como o cliente é dead code, impacto atual é zero em produção, mas o mapa é uma fonte de verdade falsa que induzirá o próximo agente a erro — recomendo handoff para correção ou remoção.

## 3. Achado C — Divergência do filtro `pipelineId` que exclui registros com `pipelineId=null`

**Veredito: CONFIRMADO no endpoint `/api/crm/board`, mas com escopo menor que o sugerido — o board principal (`/app/crm`) NÃO usa esse endpoint.**

Evidências:

- `src/features/crm360/infra/PrismaCrm360Repository.ts:369-396` — `getBoardLeads`: resolve `pipeline` a partir do `pipelineId` pedido **ou faz fallback para o pipeline default** (l.373-389). Como `ensureDefaultPipelines` (l.371) praticamente garante a existência de um pipeline default, `pipeline` é quase sempre truthy → o `where` da l.392 (`...(pipeline ? { pipelineId: pipeline.id } : {})`) **sempre** filtra por `pipelineId = <id>`, excluindo leads/negócios com `pipelineId = null` (órfãos/legados — o próprio arquivo reconhece a existência deles nos comentários das l.67 e l.132-157).
- Contraste: `getDeals` (l.341-366) **não** filtra por `pipelineId` — retorna todos os `funnel: Negocio, deletedAt: null`, incluindo `pipelineId=null`. Essa é a divergência real: a listagem de deals inclui órfãos; o board por pipeline os esconde.
- **Nuance de alcance:** o board visível em `/app/crm` (`CrmBoard`) **não consome** `/api/crm/board`. Ele usa `useCrmBoardController` → `GET /api/leads?limit=1000&funnel=...` (`src/hooks/useCrmBoardController.ts:16`), e `PrismaLeadRepository.findAllWithFilters` (`src/features/crm/infra/PrismaLeadRepository.ts:151-157`) filtra apenas por `organizationId`/`status`/`funnel`/`query` — **sem** filtro de `pipelineId`. Ou seja, leads com `pipelineId=null` **aparecem** no board principal (agrupados por `lead.status`, `src/components/CrmBoard.tsx:600-606`, e `columns` inclui todo status presente, l.128-134).
- O endpoint `/api/crm/board` (`crm360.routes.ts:27-29` → `Crm360Controller.getBoardLeads` l.96-100) **não tem consumidor frontend** localizado (grep por `/api/crm/board` em `src/**` sem resultados fora do controller/repository). Possível consumidor: clientes externos/mobile futuro — ou código morto de uma iteração anterior do CRM360.

**Conclusão:** CONFIRMADO como defeito latente de backend: `getBoardLeads` exclui `pipelineId=null` sempre que existe pipeline default (caso normal). Impacto atual limitado porque nenhum consumidor frontend usa `/api/crm/board`; se o endpoint for ativado (ex.: pelo parity client mobile, uma vez corrigido), negócios órfãos ficarão invisíveis no board. Correção mínima sugerida: incluir `pipelineId: null` no `OR` do filtro ou tratar explicitamente o caso "sem pipeline associado".

## 4. Achado D (novo, suspeita confirmada) — `handleFunnelChange` apaga todos os demais query params

**Veredito: CONFIRMADO — defeito de lógica real.**

Evidências:

- `src/hooks/useCrmBoardUrlParams.ts:25-35` — `handleFunnelChange` chama `setSearchParams(next === 'Lead' ? {} : { funnel: next }, { replace: true })`. Isso **substitui o objeto inteiro** de search params, apagando `owner`, `q`, `enrichment`, `temp` e `lead`.
- O comentário na l.30-31 indica que a intenção era remover **apenas** `lead` ("evita manter aberto o drawer de um lead que já não está no funil visível"). Os filtros `owner`/`q`/`enrichment`/`temp` são dano colateral — o usuário que alterna Lead↔Negócio perde busca, filtro de dono, enriquecimento e temperatura sem aviso.
- Contraste interno: todos os outros handlers do mesmo hook (`handleOwnerFilterChange` l.59-72, `handleEnrichmentFilterChange` l.74-87, `handleTemperatureFilterChange` l.89-102, `handleSearchQueryChange` l.104-117, `handleClearFilters` l.119-131) usam o padrão funcional `setSearchParams((prev) => { const next = new URLSearchParams(prev); ... })` que **preserva** os demais params. `handleFunnelChange` é o único que não preserva.
- `handleApplySavedView` (l.40-57) também reconstrói a URL do zero, mas isso é **intencional** (aplicar uma view = definir funnel+filtros da view; `SavedViewFilters` só persiste `owner` e `q` — `SavedViewsPanel.tsx:10-18`). Observação: `enrichment`/`temp` não fazem parte do modelo de view salva, então aplicá-las é descartado silenciosamente — comportamento consistente com o modelo, mas vale registrar.
- Nota: `pipelineId` **não** é query param do board frontend (grep em `CrmBoard.tsx`/`CrmBoardToolbar.tsx`: params usados são `funnel`, `lead`, `owner`, `q`, `enrichment`, `temp` — l.146,194,207-210). `pipelineId` só existe como query param do endpoint backend `/api/crm/board`.

**Correção mínima sugerida (para o Executor):** reescrever `handleFunnelChange` no padrão dos demais handlers — clonar `prev`, setar/deletar `funnel` e deletar `lead`, preservando `owner`/`q`/`enrichment`/`temp`.

---

## 5. Handoffs sugeridos

| Destino | Conteúdo | Prioridade |
|---|---|---|
| **Squad 80 — Mobile (Agente 84/Pia, já em curso)** | `src/mobile/deeplinks/handler.ts` ainda implementa contrato obsoleto (`birthhub://` + mapa fixo com `/app/crm/leads` e `/app/crm/deals` inexistentes); alinhar ao contrato `birthhub360://<tab>` validado por `ACTIVE_NAV_TABS`, conforme teste untracked `tests/unit/mobile/deeplinksHandler.test.ts`. Alternativa: remover handler dead code se a resolução for 100% nativa. | P1 |
| **Squad 80 / dono de `src/mobile/index.ts`** | `CRM360_PARITY_ENDPOINT_MAP`/`MobileCrm360ParityClient` usam prefixo `/api/crm360` (real: `/api/crm`) e 6 de 7 sub-rotas inexistentes. Corrigir mapa ou remover código morto. | P2 |
| **Squad 40 — CRM / Agente 04 (dono de `src/components/CrmBoard.tsx` e `src/hooks/useCrmBoard*` per `src/components/AGENTS.md`)** | `useCrmBoardUrlParams.ts:32` — `handleFunnelChange` apaga `owner`/`q`/`enrichment`/`temp` ao alternar funil. Correção mínima indicada no item 4. | P1 (bug de UX ativo em produção — `/app/crm` é rota viva) |
| **Squad 40 / backend CRM360 (dono provável de `src/features/crm360/**`)** | `PrismaCrm360Repository.getBoardLeads` (l.392) exclui `pipelineId=null` quando pipeline default existe; `GET /api/crm/board` sem consumidor frontend conhecido — decidir corrigir filtro ou deprecar endpoint. | P2 |

**Observação de governança:** nenhum arquivo de produção foi alterado; único artefato escrito é este relatório. O teste `tests/unit/mobile/deeplinksHandler.test.ts` (untracked) e demais modificações no worktree pertencem a outros agentes — não foram tocados.
