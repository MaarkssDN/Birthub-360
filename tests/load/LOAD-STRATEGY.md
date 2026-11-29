# Estratégia de Testes de Carga — BIRTH HUB 360° (ONDA-023 / T05)

Data: 2026-11-25 · Atende PEND-114 e PEND-032 (parcial) · Escopo: `tests/load/**`, `scripts/test/*load*`, `docker-compose.opensource.yml`, `package.json` (scripts `load:*`/`benchmark:*`).

## 1. Taxonomia obrigatória — benchmark sintético × teste real

| Classe | O que é | O que prova | O que NÃO prova |
|---|---|---|---|
| **Teste real de carga** | k6 contra a app de produção (ou staging fiel), com auth real, RBAC, RLS, DB real, filas e provedores | Latência/erro/throughput das rotas reais sob concorrência; SLOs de `docs/SRE.md` | — |
| **Benchmark de componente** | k6/servidor dedicado exercitando serviços reais sem a pilha HTTP completa | Registros grosseiros de CPU/event-loop dos serviços sob estresse | Latência de produção, custo de middleware/auth/RLS/DB, comportamento de fila |

**Regra dura (DEC executiva 28/11 + MISSÃO P2):** nenhum benchmark sem auth/RLS/DB pode ser apresentado como homologação integral de performance. Thresholds de benchmark de componente medem apenas a camada exercitada.

## 2. Inventário atual e classificação honesta

| Cenário | Arquivo | Runner | Classe | Estado |
|---|---|---|---|---|
| API health | `tests/load/k6-api.js` | `npm run load:k6` (serviço `k6`) | Real (mas raso: só `/health/*`) | ✅ executável |
| CRM autenticado | `tests/load/k6-crm-authenticated.js` | `npm run load:k6:crm` (serviço `k6-crm`) | **Real** — sign-up Better Auth, cookie de sessão, rotas transacionais com RLS | ✅ executável |
| Analytics / Commercial Intelligence | `tests/load/k6-analytics-commercial-intelligence.js` | **`npm run load:k6:analytics` (serviço `k6-analytics`) — ADICIONADO nesta onda** | **Real** — auth + RBAC (COMMERCIAL_INTELLIGENCE_ROLES) + RLS + seed de dados | ✅ runner criado; execução requer app de pé + rate limit alto |
| AI Voice stress | `tests/load/k6-ai-voice-stress.js` + `scripts/test/{run-k6-ai-voice-stress.mjs,ai-voice-load-server.ts}` | `npm run benchmark:k6:ai-voice-component` (alias histórico `load:k6:ai-voice`) | **Benchmark de componente** — serviços reais de IA/voz, sem auth/RLS/DB/provedores | ⚠️ **reclassificado**: era apresentado como "carga e estresse" alinhado a SLOs — corrigido nos cabeçalhos; nunca homologação |

## 3. Estratégia por domínio (o que falta para teste REAL)

Ordem de prioridade para próximas ondas (cada item exige app + Postgres + Redis; CI com Docker é pré-requisito — hoje bloqueado localmente):

1. **Autenticação + tenancy (base de tudo)** — estender `k6-crm-authenticated` com cenário multi-tenant: 2 tenants, cookies distintos, verificar vazamento zero de dados cruzados sob carga (métrica `tenant_isolation_success_rate`). Prioridade máxima: é o eixo que nenhum benchmark sintético cobre.
2. **CRM/pipeline** — já coberto parcialmente por `k6-crm`; adicionar writes (POST activities/leads) com mix read:write realista (ex.: 80/20) e estágio de soak.
3. **Analytics/CPI** — runner criado nesta onda; validar em CI e fixar baseline p95/p99 por endpoint dos 5 relatórios.
4. **Voice hub (REAL)** — cenário novo necessário: sessão de voz autenticada contra a app real com provider STT/TTS em modo controlado (fake provider no CI, real em staging). Hoje **inexistente** — o k6-ai-voice mede só serviço.
5. **IA (copiloto/automações)** — endpoints de IA têm custo de token; cenário deve medir latência + error rate com cota de budget (`ai-budget`), nunca throughput cego.
6. **Filas/workers** — carga não é HTTP: medir lag de fila BullMQ/Temporal sob burst de jobs (enqueue rate vs drain rate), DLQ growth e retries. Ferramenta: script de enqueue + métricas do worker, não k6 HTTP.
7. **Banco/RLS** — `pg_stat` sob carga dos cenários acima: planos de query dos endpoints quentes, tempo de `set_config('app.current_tenant_id')` por request, lock waits. Complemento obrigatório dos testes HTTP.
8. **Integrações externas** — contract/sandbox (Bitrix/WhatsApp) conforme PEND-010/GAP-10; rate limits dos provedores devem entrar no perfil de carga.

## 4. Thresholds de referência (teste real)

- `http_req_failed < 1%` nas rotas de negócio; `p95 < 500ms`, `p99 < 800ms` (SLO `docs/SRE.md`); agregações analíticas têm teto próprio (`PERFORMANCE_BUDGETS.md`).
- Todo cenário novo DEVE declarar: auth usada, tenant(s), mix de operações, volume de dados seedado, thresholds e o que NÃO cobre.

## 5. Bloqueios conhecidos

- Docker daemon indisponível nesta sessão → nenhum cenário executado; validação dos runners novos fica para CI.
- `k6-ai-voice` real depende de decisão sobre provider de voz em CI (custo/credenciais) — registrado para Agente 00/ONDA-013.
