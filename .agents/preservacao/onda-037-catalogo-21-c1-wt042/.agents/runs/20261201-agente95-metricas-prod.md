# Relatório — Agente 95 (Íon) · Métricas/Alertas de Aplicação em Produção (PEND-184)

- MISSÃO_ID: B360-AGENTE95-METRICAS-PROD-20261201
- DATA: 2026-12-01
- BRANCH: `onda-032/pend184-app-metrics`
- WORKTREE: `D:\Github\Birthub-360-worktrees\onda-032-pend184\wt-95-metrics` (sparse: `/infrastructure/`, `/docs/`, `/.agents/runs/`)
- BASE: `ae395c348e` (a branch parte do rascunho IaC `onda-032/pend184-iac-audit`, que já contém `ae395c348e` + commits Terraform do Terra/91)

## 1. O que já existia (evidência)

A instrumentação de aplicação **já existe e está madura** na base `ae395c348e` — a lacuna do PEND-184 não era código de métrica, era **destino em produção**:

- **Endpoint `/metrics` (Prometheus/prom-client)**:
  - App HTTP: `src/bootstrap/observability.ts` → `mountMetricsEndpoint()` — montado só com `EXPOSE_METRICS=true`, protegido por `requirePlatformOperator` (header `x-platform-operator-token` ou query `?operator_token=`).
  - Worker dedicado: `src/bootstrap/workerServer.ts` — `/metrics` na `WORKER_HEALTH_PORT` (default 3006), mesma proteção por operator token; emite `birthhub360_worker_up` via `setWorkerProcessUp` (`src/lib/queue/metrics.ts:117`).
- **Métricas de domínio reais**: `bullmq_queue_*` (`src/lib/queue/metrics.ts`), `bitrix_sync_failures_total` (`src/features/integrations/bitrix/service/metrics.ts`), `ai_usage_cost_usd_total`/`ai_usage_budget_usd_total` (`src/lib/ai/metrics.ts`), `pg_pool_*` (`src/lib/prisma.ts`), `redis_connection_up`, `http_server_duration_milliseconds_*` (`src/shared/middlewares/httpMetrics.ts`).
- **Regras de alerta completas**: `infrastructure/observability/alert.rules.yml` (309 linhas — 5xx, latência, filas, Bitrix, budget IA, DB pool, Redis, event loop, heap). Porém o `prometheus.yml` vizinho scrapeia **só alvos locais** (`host.docker.internal:3000`, `app:3000`, `otel-collector:9464`) e o próprio cabeçalho declara: "NÃO scrapea nenhuma instância de produção".
- **Deps**: `prom-client@^15`, `@opentelemetry/*` e `@sentry/node`+`@sentry/react` já no `package.json`.
- **Produção real**: EC2 single-node + Docker Compose, deploy manual (`docs/operations/PRODUCTION_ARCHITECTURE.md`, `DEPLOY_EC2.md`). `infrastructure/observability/**` é stack local (`docker-compose.opensource.yml`).

**Lacuna real**: nada em produção coletava `/metrics` nem alertava sobre sinais de aplicação. O rascunho Terraform do Terra (`onda-032/pend184-iac-audit`) cobre só infra AWS (EC2, backup, SG, SNS+CPU/status-check em `observability.tf`).

## 2. O que foi implementado (mínimo viável)

`infrastructure/terraform/app-metrics.tf` (novo) + variáveis em `variables.tf` + README atualizado:

- `aws_ssm_parameter` SecureString guarda `PLATFORM_OPERATOR_TOKEN` (nunca em user_data/state legível).
- `aws_ssm_document` + `aws_ssm_association` instalam/configuram **CloudWatch Agent** no nó: scrape Prometheus de `127.0.0.1:3005/metrics` (app) e `127.0.0.1:3006/metrics` (worker) com `?operator_token=` via SSM SecureString (sed placeholder, token não vai em argv), publicando no namespace `BirthHub360/App`.
- 3 alarmes CloudWatch → SNS existente (`observability.tf`): `AppWorkerDown` (`birthhub360_worker_up<1`, breaching-on-missing), `AppRedisBullmqDown` (`redis_connection_up{role=bullmq}<1`), `AppDbPoolSaturated` (`pg_pool_waiting_requests>0`) — por job de scrape app/worker.
- Tudo atrás de `app_metrics_enabled` (default `false`) + `app_metrics_operator_token` (sensitive). **Zero mudança em código de aplicação** — o contrato `/metrics`+operator token já existia.

Correção feita nesta sessão sobre o rascunho herdado da sessão anterior: `wait_until_success` → `wait_for_success_timeout_seconds = 600` (argumento inexistente em `aws_ssm_association` no provider AWS ~>5.0 — quebraria o `plan`).

## 3. Validação

- Sintaxe/referências revisadas manualmente: `aws_instance.app`, `aws_iam_role.app`, `aws_sns_topic.alarms`, `local.name` (network.tf) existem; IAM da EC2 já tem `CloudWatchAgentServerPolicy` + `AmazonSSMManagedInstanceCore` (compute.tf) — SSM Run Command funciona sem chave PEM.
- `terraform`/`tofu` CLI **indisponível** no ambiente → `fmt`/`validate`/`plan` NÃO executados (mesma limitação declarada no README do Terra: sem credenciais cloud, B2.7). Arquivo segue o estilo fmt dos demais `.tf`.
- Zero secrets: token é `sensitive` + SecureString; scrape usa placeholder `__OPERATOR_TOKEN__` + `sed`.
- Biome/tsc não se aplicam (somente `.tf`, `.md`).

## 4. Limitações declaradas (draft honesto)

- **Alertas de rate/razão não portados**: `HighErrorRate5xx`, `BitrixSyncFailuresHigh`, `QueueStalled`, `AIBudgetOverrun`, `HighHttpLatency` dependem de `rate()`/`histogram_quantile` — CloudWatch metric math não equivale. Continuam em `alert.rules.yml` para quando houver Prometheus scrapeando prod (ex.: ECS/serviço dedicado ou CW Agent→Prometheus remoto — follow-up).
- **Dimensões CW**: nomes exatos que o CW Agent deriva dos labels Prometheus (`job`, `role`, `queue`, `http_status_code`) devem ser confirmados no 1º scrape real (`aws cloudwatch list-metrics --namespace BirthHub360/App`).
- **Pré-requisito de app**: produção precisa `EXPOSE_METRICS=true` + `PLATFORM_OPERATOR_TOKEN` setados nos processos app e worker (via `.env` do deploy EC2 — ver `docs/operations/DEPLOY_EC2.md`); sem isso o módulo não deve ser ligado.
- **Worker dedicado**: `AppWorkerDown` dá falso positivo se `ENABLE_QUEUES`/worker não rodar no nó — documentado na variable description e no alarme.
- **Cardinalidade**: métricas com label `queue` geram série CW por fila — alarmes por fila ficam como follow-up.
- Associação SSM roda 1x no apply; rotação do token exige re-associação (`terraform apply -replace` ou re-run manual do documento).

## 5. Referências

- Branch relacionada: `onda-032/pend184-iac-audit` (Terra/91, Terraform fundação) — `app-metrics.tf` depende de `aws_instance.app`/`aws_iam_role.app`/`aws_sns_topic.alarms` criados lá.
- Handoff origem: `.agents/runs/20261201-agente91-pend184.md` (observability.tf aponta métricas de app para o Agente 95).
