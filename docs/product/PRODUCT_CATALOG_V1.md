# PRODUCT CATALOG V1 — Catálogo Comercial de 21 Módulos

**Versão:** 1.0  
**Data:** 29/11/2026  
**Status:** Oficial  
**Owner:** Agente 00 (Astra)  
**Auditor:** Agente 09 (Silas)

---

## Visão Geral

Este documento é a fonte canônica do catálogo comercial de módulos do Birth Hub 360. Define os 21 SKUs oficiais (Software Development Kits) que compõem a oferta comercial da plataforma.

**Decisões fundamentais:**
- **21 SKUs oficiais** — contagem fixa, não inclui candidatos
- **Somente entitlement** — sem preço no código (planTier opcional e vazio)
- **11 pilares de UX** — taxonomia de navegação distinta do catálogo comercial
- **2 módulos "em breve"** — voz-telefonia e mobile-field (coming_soon)
- **2 candidatos** — customer-success e financeiro (expansão futura, fora da contagem)

---

## Camadas do Sistema

### Camada 1: 11 Pilares de UX (Navegação)
- P01–P08: Pilares funcionais principais
- M09–M11: Módulos complementares
- **Arquivo:** `src/components/layout/moduleRegistry.ts`
- **Owner:** 31-Noa
- **Propósito:** Organização visual e navegação do usuário

### Camada 2: 21 Módulos Comerciais (Catálogo)
- **Arquivo:** `src/config/product-modules.ts`
- **Owner:** 21-Zara (contratos), 27-Vic (entitlements)
- **Propósito:** SKUs vendáveis como entitlement por organização

---

## Os 21 Módulos Comerciais

### Camada Comercial (9 SKUs)

| # | Key | Label | Estado | Owner | Rotas Principais |
|---|-----|-------|--------|-------|------------------|
| 01 | crm-comercial | CRM Comercial | ativo | 41-Cadu | /app/crm, /app/crm360, /app/companies, /app/contacts, /app/activities |
| 02 | prospeccao-ldr | Prospecção LDR | ativo | 43-Amon | /app/prospect, /app/prospect/inteligente, /app/market-intelligence/* |
| 03 | cadencias-outbound | Cadências Outbound | ativo | 44-Lola | /app/cadence |
| 04 | orquestracao-vendas | Orquestração de Vendas | parcial | 47-Dante | /app/jornadas, /app/playbooks, /app/processos, /app/roteiros |
| 05 | propostas-contratos | Propostas e Contratos | ativo | 42-Lívia | /app/propostas, /app/editor |
| 06 | agenda-reunioes | Agenda e Reuniões | ativo | 45-Otto | /app/calendar, /book/:slug |
| 07 | inbox-atendimento | Inbox de Atendimento | parcial | 66-Kiko | /app/mesa-tratamento |
| 08 | social-selling | Social Selling | ativo | 43-Amon | /social-selling |
| 09 | mobile-field | Mobile & Field | em breve | 80-Navi | sem rota web (app Capacitor) |

### Camada Inteligência (7 SKUs)

| # | Key | Label | Estado | Owner | Rotas Principais |
|---|-----|-------|--------|-------|------------------|
| 10 | ia-copiloto | IA Copiloto | ativo | 74-Luca | /app/intelligence, /app/intelligence/elite-agent, /app/copiloto_ia |
| 11 | enxame-agentes | Enxame de Agentes | ativo | 71-Clara | /app/intelligence (swarm), missões, observability |
| 12 | criador-agentes | Criador de Agentes | ativo | 71-Clara | SuperagentCreator, AgentQualityPanel |
| 13 | base-conhecimento | Base de Conhecimento | ativo | 73-Numa | /app/knowledge |
| 14 | automacoes | Automações | ativo | 76-Dex | /app/automations |
| 15 | ecossistema-conectores | Ecossistema de Conectores | ativo | 50-Atlas | /app/integrations, /app/bitrix |
| 16 | api-webhooks | API e Webhooks | parcial | 29-Lia | settings/api-keys, /app/webhooks |

### Camada Gestão/Compliance (5 SKUs)

| # | Key | Label | Estado | Owner | Rotas Principais |
|---|-----|-------|--------|-------|------------------|
| 17 | analytics-bi | Analytics & BI | ativo | 49-Malu | /app/analytics, /app/winloss, /app/reports, /app/gamification |
| 18 | forecast-metas | Forecast e Metas | ativo | 46-Sofia | /app/forecast, /app/metas, /app/pipeline_ponderado |
| 19 | hub-inteligencia | Hub de Inteligência | ativo | 49-Malu | /app/commercial_intelligence |
| 20 | voz-telefonia | Voz e Telefonia | em breve | 60-Aurora | voice-hub, outbound, dialer (hidden) |
| 21 | lgpd-compliance | LGPD e Compliance | parcial | 07-Íris | telas LGPD/audit |

---

## Módulos Candidatos (Expansão Futura)

Estes módulos NÃO contam nos 21 SKUs oficiais. Serão avaliados para inclusão futura mediante homologação e autorização específica.

| Candidato | Key | Owner | Ondas | Binding |
|-----------|-----|-------|-------|---------|
| customer-success | customer-success | 46-Sofia | ONDA-042 | churn-retention CONFIRMADO (NOVO_SOBRE_SERVICO_REAL + rota HTTP + ChurnPredictionService) |
| financeiro | financeiro | 26-Dália (provisório) | ONDA-043 | billing-revenue NÃO CONFIRMADO (NOVO_FONTE_PARCIAL, sem fonte real) |

---

## Regras de Negócio

### Entitlement (Sem Preço)
- Cada SKU é concedido como entitlement por organização
- `planTier` é opcional e vazio (sem tiers de preço no código)
- Não há motor de cobrança implementado
- Organizações legadas sem configuração mantêm todos os módulos ativos

### Estados dos Módulos
- **ativo**: Funcional e disponível para contratação
- **parcial**: Funcional mas com limitações conhecidas ou decisões pendentes
- **em breve**: coming_soon, sem rota ativa até reabrir gates
- **candidato**: Fora da contagem oficial, expansão futura

### Gates de Liberação
- **voz-telefonia**: GATED até reabrir gate 17→12
- **mobile-field**: GATED até reabrir gate 17→12
- **customer-success**: ONDA-042 após ONDA-037 aprovada
- **financeiro**: ONDA-043 após fonte real de faturamento confirmada

---

## Dependências entre Módulos

### Dependências Críticas
- **crm-comercial** → alwaysActive (base de todos os outros)
- **prospeccao-ldr** → depende de ecossistema-conectores (enriquecimento)
- **cadencias-outbound** → depende de ecossistema-conectores (WhatsApp, e-mail)
- **inbox-atendimento** → depende de ecossistema-conectores (canais)
- **enxame-agentes** → depende de ia-copiloto (LLM)
- **criador-agentes** → depende de enxame-agentes (runtime)
- **analytics-bi** → depende de crm-comercial (dados de funil)
- **forecast-metas** → depende de analytics-bi (métricas)
- **hub-inteligencia** → depende de analytics-bi (BI consolidado)

### Dependências de Compliance
- **lgpd-compliance** → transversal, afeta todos os módulos com dados pessoais
- **api-webhooks** → depende de ecossistema-conectores (webhooks inbound)

---

## Critérios de Aceite por Módulo

Cada módulo deve atender aos seguintes critérios para ser considerado "ativo":

1. **Funcionalidade real**: Não pode haver telas mock ou dados fabricados
2. **Isolamento por tenant**: Dados isolados por organização
3. **Testes verdes**: Suítes de teste do módulo passando
4. **Evidência visual**: Screenshots reais das telas
5. **Parecer do Agente 09**: Auditoria independente aprovada
6. **Documentação**: Atualizada em PRODUCT_CATALOG_V1.md

---

## Histórico de Decisões

| Data | Decisão | Fonte |
|------|---------|-------|
| 29/11/2026 | 21 SKUs oficiais mantidos | Deliberação humana item 1 |
| 29/11/2026 | Somente entitlement, sem preço | Decisão original 2 |
| 29/11/2026 | /app/propostas → propostas-contratos | Decisão original 3 |
| 29/11/2026 | commercial_intelligence → hub-inteligencia | Decisão original 3 |
| 29/11/2026 | voz-telefonia e mobile-field "em breve" | Decisão original 4 |
| 29/11/2026 | Tela "não contratado" com botão de upgrade | Decisão original 5 |
| 29/11/2026 | PRODUCT_CATALOG_V1.md independente | Decisão original 6 |
| 29/11/2026 | customer-success = retenção/churn | Decisão original 7 |
| 29/11/2026 | financeiro = análise de receita | Decisão original 7 |
| 29/11/2026 | Candidatos fora da contagem oficial | Deliberação humana item 1 |
| 29/11/2026 | 26-Dália owner provisória financeiro | Deliberação humana item 2 |
| 29/11/2026 | Criador de Agentes mantido como SKU | Deliberação humana item 3 |
| 29/11/2026 | Inbox Unificado aprovado (B4.6) | Deliberação humana item 4 |
| 29/11/2026 | Mobile Push/Contatos aprovados (B4.4/B4.9) | Deliberação humana item 5 |

---

## Referências

- **Matriz de módulos:** `D:\PRESERVACAO\BIRTHUB360_OPERACAO_GLOBAL_CONSOLIDACAO_E_EXECUCAO\38-MATRIZ-MODULOS-21.csv`
- **Registro de owners:** `D:\PRESERVACAO\BIRTHUB360_OPERACAO_GLOBAL_CONSOLIDACAO_E_EXECUCAO\38-REGISTRO-OWNERS-E-CRITERIOS-CATALOGO-21.md`
- **Adendo do catálogo:** `D:\PRESERVACAO\BIRTHUB360_OPERACAO_GLOBAL_CONSOLIDACAO_E_EXECUCAO\36-ADENDO-CATALOGO-21-MODULOS.md`
- **Plano V4:** `C:\Users\Marcelo\Desktop\MARCELO\PLANO-CATALOGO-21-MODULOS-V4.html`
- **AGENTS.md:** `D:\Github\Birthub-360\AGENTS.md`

---

**Nota de governança:** Este documento é mantido pelo Agente 00. Alterações exigem deliberação humana e atualização da matriz de rastreabilidade.
