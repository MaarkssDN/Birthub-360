# PRODUCT CATALOG V2 — Catálogo Comercial de 23 Produtos

**Versão:** 2.0
**Data:** 2026-12-08
**Status:** Definido por decisão do Marcelo (2026-12-08 ~14:18 -03) — implementação local; parecer G4 (Agente 09, Silas) pendente
**Owner:** Agente 00 (Astra)
**Revisão:** Agente 30 (Violeta, Squad 30) — matriz completa em `~/workspace/Birthub-360-redesign/CATALOGO-23-PRODUTOS.md`
**Antecessor:** `PRODUCT_CATALOG_V1.md` (21 SKUs, 29/11/2026, PRs #602/#648, head `4a0c45071…`) — V1 continua como registro histórico da base de 21.

---

## Visão Geral

Este documento é a fonte do catálogo comercial de produtos do Birth Hub 360 após a decisão de 2026-12-08. Define os **23 produtos** que compõem a oferta comercial da plataforma.

**Decisões fundamentais:**
- **23 produtos** — 21 SKUs do V1 + Customer Success (22) + Financeiro (23); cada produto aparece uma única vez na contagem comercial
- **Somente entitlement** — sem preço no código (planTier opcional e vazio); **preços, planos e cobrança recorrente continuam pendentes de decisão — nada disso existe neste documento nem no código**
- **11 pilares de UX** — taxonomia de navegação distinta do catálogo comercial
- **3 produtos "em breve"** — voz-telefonia, mobile-field e financeiro (coming_soon)
- **Fonte canônica do código:** `src/config/product-modules.ts` (23 entradas)

---

## Os 23 Produtos Comerciais

### Camada Comercial (9 produtos)

| # | Key | Label | Estado | Módulo | Rotas Principais |
|---|-----|-------|--------|--------|------------------|
| 01 | crm-comercial | CRM Comercial | ativo | P01 | /app/crm, /app/crm360, /app/companies, /app/contacts, /app/activities |
| 02 | prospeccao-ldr | Prospecção LDR | ativo | P02 | /app/prospect, /app/prospect/inteligente, /app/market-intelligence/* |
| 03 | cadencias-outbound | Cadências Outbound | ativo | P03 | /app/cadence |
| 04 | orquestracao-vendas | Orquestração de Vendas | parcial | P03 | /app/jornadas, /app/playbooks, /app/processos, /app/roteiros |
| 05 | propostas-contratos | Propostas e Contratos | ativo | P01 + P03 | /app/propostas, /app/editor |
| 06 | agenda-reunioes | Agenda e Reuniões | ativo | P03 | /app/calendar, /book/:slug |
| 07 | inbox-atendimento | Inbox de Atendimento | parcial | P08 | /app/mesa-tratamento |
| 08 | social-selling | Social Selling | ativo | M11 | /social-selling |
| 09 | mobile-field | Mobile & Field | em breve | M10 | sem rota web (app Capacitor) |

### Camada Inteligência (7 produtos)

| # | Key | Label | Estado | Módulo | Rotas Principais |
|---|-----|-------|--------|--------|------------------|
| 10 | ia-copiloto | IA Copiloto | ativo | P06 | /app/intelligence, /app/intelligence/elite-agent, /app/copiloto_ia |
| 11 | enxame-agentes | Enxame de Agentes | ativo | P06 | /app/intelligence (swarm), missões, observability |
| 12 | criador-agentes | Criador de Agentes | ativo | P06 | SuperagentCreator, AgentQualityPanel |
| 13 | base-conhecimento | Base de Conhecimento | ativo | P06 | /app/knowledge |
| 14 | automacoes | Automações | ativo | P07 | /app/automations |
| 15 | ecossistema-conectores | Ecossistema de Conectores | ativo | P07 | /app/integrations, /app/bitrix |
| 16 | api-webhooks | API e Webhooks | parcial | M09 | settings/api-keys, /app/webhooks |

### Camada Gestão/Compliance (7 produtos)

| # | Key | Label | Estado | Módulo | Rotas Principais |
|---|-----|-------|--------|--------|------------------|
| 17 | analytics-bi | Analytics & BI | ativo | P04 | /app/analytics, /app/winloss, /app/reports, /app/gamification |
| 18 | forecast-metas | Forecast e Metas | ativo | P05 | /app/forecast, /app/metas, /app/pipeline_ponderado |
| 19 | hub-inteligencia | Hub de Inteligência | ativo | P06 | /app/commercial_intelligence |
| 20 | voz-telefonia | Voz e Telefonia | em breve | P08 | voice-hub, outbound, dialer (hidden) |
| 21 | lgpd-compliance | LGPD e Compliance | parcial | M09 | telas LGPD/audit |
| 22 | customer-success | Customer Success | **parcial** | P06 | sem rota web — API `POST /api/intelligence/suite/churn/predict` |
| 23 | financeiro | Financeiro | **em breve** | M09 | sem rota web — sem fonte de receita |

---

## Os dois produtos novos (V2)

### 22 — Customer Success (`customer-success`) — PARCIAL

- **Finalidade:** retenção e risco de churn.
- **Fonte de dados real:** `ChurnPredictionService` (`src/features/analytics/services/churn-prediction.service.ts`) — previsão por LLM (`local-llama3-fast`) com fallback determinístico por regras — exposto em `POST /api/intelligence/suite/churn/predict` (montada, atrás de `requireTenant`).
- **Limitação honesta:** não existe tela de jornada de retenção; nenhum componente consome o serviço. O produto é visível e concedível, mas a experiência é parcial — nunca simulado como pronto.
- **Permissão:** entitlement por organização (`OrganizationModules`); a rota já exige `requireTenant`.

### 23 — Financeiro (`financeiro`) — EM BREVE

- **Finalidade:** análise de receita e faturamento.
- **Fonte de dados:** **nenhuma** — não existe fonte de receita/faturamento no sistema. O `Billing`/`Usage` é consumo de IA e declara explicitamente que não é faturamento (não existe plano, assinatura, fatura nem provedor de pagamento).
- **Consequência:** produto visível como "Em breve" (`coming_soon`, não selecionável no SetupWizard); nenhuma métrica de receita implementada ou inventada. Preços, planos e cobrança recorrente seguem pendentes de decisão.

---

## Regras de Negócio

### Entitlement (Sem Preço)
- Cada produto é concedido como entitlement por organização (`OrganizationModules`, `Setting organization.modules`).
- `planTier` é opcional e vazio (sem tiers de preço no código).
- Não há motor de cobrança implementado.
- Organizações legadas sem configuração mantêm todos os módulos ativos — a expansão do catálogo concede os 23 automaticamente a organizações legadas.

### Estados dos Produtos
- **ativo**: Funcional e disponível para contratação.
- **parcial**: Funcional mas com limitações conhecidas ou decisões pendentes.
- **em breve**: coming_soon, sem rota ativa até reabrir gates (não selecionável no SetupWizard, selo "Em Breve").

### Gates de Liberação
- **voz-telefonia**: GATED até reabrir gate 17→12.
- **mobile-field**: GATED até reabrir gate 17→12.
- **financeiro**: GATED até fonte real de faturamento confirmada (decisão do Marcelo pendente).

---

## Divergências conhecidas (não resolvidas neste documento)

- `orquestracao-vendas`: catálogo diz "parcial", verificação estática indica IMPLEMENTADO.
- `social-selling`: catálogo diz "ativo", verificação estática indica PARCIAL (conteúdo estático, sem `/api`).
- `ecossistema-conectores`: catálogo diz "ativo", verificação estática indica PARCIAL ("Integrações" é o único destino parcial dos 46).
- `api-webhooks`: rotas `settings/api-keys` e `/app/webhooks` não encontradas em `AppLayout.tsx`.
- `lgpd-compliance`: rotas de servidor existem, mas a rota de exposição na navegação não foi verificada.
- Landing anuncia "VoiceHub Telefonia — Em Produção" enquanto o backend responde 503 `MODULE_NOT_READY`.
- Detalhes, evidências e decisões pendentes: `~/workspace/Birthub-360-redesign/CATALOGO-23-PRODUTOS.md` (§§2–6).

---

## Histórico de Decisões

| Data | Decisão | Fonte |
|------|---------|-------|
| 29/11/2026 | 21 SKUs oficiais mantidos | Deliberação humana item 1 (V1) |
| 29/11/2026 | Somente entitlement, sem preço | Decisão original 2 (V1) |
| 29/11/2026 | customer-success = retenção/churn; financeiro = análise de receita | Decisão original 7 (V1) |
| 29/11/2026 | Candidatos fora da contagem oficial de 21 | Deliberação humana item 1 (V1) |
| 2026-12-08 | **Composição definida em 23 produtos: 21 SKUs + Customer Success (22) + Financeiro (23)** | **Decisão do Marcelo, 2026-12-08 ~14:18 -03** |
| 2026-12-08 | Implementação local autorizada; preços/planos/cobrança seguem pendentes | Decisão do Marcelo, 2026-12-08 ~14:18 -03 |

---

**Nota de governança:** Este documento é mantido pelo Agente 00. Alterações exigem deliberação humana e atualização da matriz de rastreabilidade. A matriz de revisão com evidências por produto vive em `~/workspace/Birthub-360-redesign/CATALOGO-23-PRODUTOS.md`.
