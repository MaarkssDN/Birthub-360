# PEND-184 (rascunho) — Agente 95 (Íon): métricas e alertas de APLICAÇÃO em produção.
#
# Contexto: a instrumentação da aplicação JÁ EXISTE e está validada em código —
#   - endpoint /metrics (formato Prometheus, prom-client) em src/bootstrap/observability.ts
#     (app HTTP, porta env.PORT default 3005) e src/bootstrap/workerServer.ts
#     (worker dedicado, WORKER_HEALTH_PORT default 3006). Ambos exigem
#     EXPOSE_METRICS=true e o token de operador de plataforma
#     (PLATFORM_OPERATOR_TOKEN) via header x-platform-operator-token ou query
#     ?operator_token= — ver src/shared/middlewares/requirePlatformOperator.ts.
#   - métricas de fila BullMQ (waiting/active/failed/stalled/completed/retry/DLQ/idade)
#     em src/lib/queue/metrics.ts; falhas de sync Bitrix em
#     src/features/integrations/bitrix/service/metrics.ts; custo de IA em
#     src/lib/ai/metrics.ts; pool pg e conexão Redis em src/lib/prisma.ts +
#     src/lib/queue/metrics.ts.
#   - regras de alerta Prometheus completas em
#     infrastructure/observability/alert.rules.yml (stack LOCAL via
#     docker-compose; em produção AWS não havia destino para elas).
#
# O que este arquivo faz (mínimo viável, sem re-arquitetar):
#   1. Guarda o PLATFORM_OPERATOR_TOKEN em SSM Parameter Store (SecureString) —
#      nunca em user_data/terraform state legível.
#   2. Via AWS SSM (Run Command agendado por associação), instala/configura o
#      CloudWatch Agent no nó para scrape dos dois /metrics via
#      "prometheus_config_path" e publica no namespace "BirthHub360/App".
#   3. Cria alarmes CloudWatch para os sinais de aplicação que se traduzem
#      bem para métrica única do CloudWatch (sem rate()/ratio — esses ficam no
#      Prometheus, ver alert.rules.yml):
#        - AppWorkerDown          (birthhub360_worker_up < 1)
#        - AppRedisBullmqDown     (redis_connection_up{role="bullmq"} < 1)
#        - AppDbPoolSaturated     (pg_pool_waiting_requests > 0)
#
# LIMITAÇÕES DECLARADAS (draft honesto — ver relatório do agente):
#   - Alertas dependentes de rate/razão (HighErrorRate5xx, BitrixSyncFailuresHigh,
#     QueueStalled, AIBudgetOverrun) NÃO foram portados: CloudWatch metric math
#     não agrega séries nem calcula rate de counters Prometheus de forma
#     equivalente. Continuam cobertos por alert.rules.yml onde houver Prometheus
#     scrapeando (caminho OCI/Render). Aqui o caminho é CW Agent → CloudWatch.
#   - Métricas com label `queue` (bullmq_queue_*) geram uma série CW por fila —
#     alarmes por fila exigiriam for_each sobre nomes de fila do código TS;
#     deixado como follow-up (ver README § Cobertura).
#   - Os nomes EXATOS das dimensões que o CW Agent deriva dos labels Prometheus
#     (job, role, queue, http_status_code...) devem ser confirmados no primeiro
#     scrape real (`aws cloudwatch list-metrics --namespace BirthHub360/App`) —
#     os alarmes abaixo assumem label→dimensão com o nome original minúsculo.
#   - Requer na aplicação: EXPOSE_METRICS=true e PLATFORM_OPERATOR_TOKEN
#     configurados nos processos app e worker (ver .env.example / DEPLOY_EC2.md).

locals {
  metrics_enabled = var.app_metrics_enabled && var.app_metrics_operator_token != ""
  metrics_token_param_name = "${local.name}/app-metrics/operator-token"
  metrics_namespace       = "BirthHub360/App"
  cw_agent_cluster_name   = "birthhub360-app"
  # Jobs de scrape do prometheus.yaml gerado no nó — o label `job` do Prometheus
  # vira dimensão CloudWatch e desambigua app vs worker (ambos expõem as mesmas
  # famílias de métricas, ex.: redis_connection_up, pg_pool_*).
  metrics_scrape_jobs = ["birthhub-app", "birthhub-worker"]
}

# --- Token de operador em SSM SecureString (lido pelo nó em runtime) ---

resource "aws_ssm_parameter" "app_metrics_token" {
  count = local.metrics_enabled ? 1 : 0

  name        = local.metrics_token_param_name
  description = "PLATFORM_OPERATOR_TOKEN usado pelo CloudWatch Agent para scrape de /metrics (app+worker). PEND-184."
  type        = "SecureString"
  value       = var.app_metrics_operator_token

  tags = { Name = "${local.name}-app-metrics-token" }
}

# A role da EC2 já tem CloudWatchAgentServerPolicy (compute.tf). Aqui só o
# mínimo extra: ler o próprio parâmetro SecureString (e o kms:Decrypt da chave
# aws/ssm gerenciada que o protege).
data "aws_kms_alias" "ssm" {
  count = local.metrics_enabled ? 1 : 0
  name  = "alias/aws/ssm"
}

data "aws_iam_policy_document" "app_metrics_token_read" {
  count = local.metrics_enabled ? 1 : 0

  statement {
    sid       = "ReadMetricsOperatorToken"
    actions   = ["ssm:GetParameter"]
    resources = [aws_ssm_parameter.app_metrics_token[0].arn]
  }

  statement {
    sid       = "DecryptSsmManagedKey"
    actions   = ["kms:Decrypt"]
    resources = [data.aws_kms_alias.ssm[0].target_key_arn]
  }
}

resource "aws_iam_role_policy" "app_metrics_token_read" {
  count = local.metrics_enabled ? 1 : 0

  name   = "${local.name}-app-metrics-token-read"
  role   = aws_iam_role.app.name
  policy = data.aws_iam_policy_document.app_metrics_token_read[0].json
}

# --- Documento SSM: instala/configura CloudWatch Agent com scrape Prometheus ---

resource "aws_ssm_document" "app_metrics_agent" {
  count = local.metrics_enabled ? 1 : 0

  name            = "${local.name}-app-metrics-agent"
  document_type   = "Command"
  document_format = "YAML"

  content = yamlencode({
    schemaVersion = "2.2"
    description   = "PEND-184: CloudWatch Agent scrape /metrics do app (:${var.app_metrics_app_port}) e do worker (:${var.app_metrics_worker_port}) via Prometheus endpoint protection por operator_token."
    mainSteps = [
      {
        action = "aws:runShellScript"
        name   = "configureCloudWatchAgent"
        inputs = {
          runCommand = [
            <<-EOT
              #!/bin/bash
              set -euo pipefail

              # 1) Token do operador via SSM SecureString (nunca embutido no documento).
              TOKEN="$(aws ssm get-parameter \
                --name "${local.metrics_token_param_name}" \
                --with-decryption \
                --region "${var.aws_region}" \
                --query 'Parameter.Value' --output text)"

              AGENT_ETC=/opt/aws/amazon-cloudwatch-agent/etc
              mkdir -p "$AGENT_ETC"

              # 2) prometheus.yaml — scrape dos dois processos. metrics_path aceita
              #    query string; o app aceita operator_token via ?operator_token=
              #    (requirePlatformOperator). Placeholder substituído por sed para
              #    não vazar o token em argv/log do heredoc.
              cat > "$AGENT_ETC/prometheus.yaml" <<'PROM'
              global:
                scrape_interval: ${var.app_metrics_scrape_interval_seconds}s
              scrape_configs:
                - job_name: birthhub-app
                  metrics_path: '/metrics?operator_token=__OPERATOR_TOKEN__'
                  static_configs:
                    - targets: ['127.0.0.1:${var.app_metrics_app_port}']
                - job_name: birthhub-worker
                  metrics_path: '/metrics?operator_token=__OPERATOR_TOKEN__'
                  static_configs:
                    - targets: ['127.0.0.1:${var.app_metrics_worker_port}']
              PROM
              sed -i "s|__OPERATOR_TOKEN__|${TOKEN}|g" "$AGENT_ETC/prometheus.yaml"
              # Token em claro só para root (agente roda como root): sem leitura p/ outros.
              chmod 600 "$AGENT_ETC/prometheus.yaml"
              unset TOKEN

              # 3) amazon-cloudwatch-agent.json — namespace próprio + ClusterName
              #    (exigido pelo coletor prometheus do CW Agent) + InstanceId.
              cat > "$AGENT_ETC/amazon-cloudwatch-agent.json" <<JSON
              {
                "agent": {
                  "metrics_collection_interval": ${var.app_metrics_scrape_interval_seconds},
                  "run_as_user": "root"
                },
                "metrics": {
                  "namespace": "${local.metrics_namespace}",
                  "append_dimensions": {
                    "InstanceId": "\${aws:InstanceId}"
                  },
                  "aggregation_dimensions": [["ClusterName"]],
                  "metrics_collected": {
                    "cpu": {
                      "measurement": ["cpu_usage_idle", "cpu_usage_iowait", "cpu_usage_user", "cpu_usage_system"],
                      "metrics_collection_interval": ${var.app_metrics_scrape_interval_seconds},
                      "totalcpu": true
                    },
                    "mem": {
                      "measurement": ["mem_used_percent"],
                      "metrics_collection_interval": ${var.app_metrics_scrape_interval_seconds}
                    },
                    "disk": {
                      "measurement": ["used_percent"],
                      "metrics_collection_interval": ${var.app_metrics_scrape_interval_seconds},
                      "resources": ["/"]
                    },
                    "prometheus": {
                      "cluster_name": "${local.cw_agent_cluster_name}",
                      "prometheus_config_path": "$AGENT_ETC/prometheus.yaml"
                    }
                  }
                }
              }
              JSON

              # 4) Garante o agente instalado (AL2023: pacote amazon-cloudwatch-agent
              #    via dnf; se o nome do pacote mudar na AMI, ajustar aqui — rascunho).
              if ! command -v amazon-cloudwatch-agent-ctl >/dev/null 2>&1; then
                dnf install -y amazon-cloudwatch-agent || yum install -y amazon-cloudwatch-agent
              fi

              # 5) Aplica a config (modo ec2, start imediato).
              /opt/aws/amazon-cloudwatch-agent/bin/amazon-cloudwatch-agent-ctl \
                -a fetch-config -m ec2 -s \
                -c "file:$AGENT_ETC/amazon-cloudwatch-agent.json"
            EOT
          ]
        }
      }
    ]
  })
}

# --- Associação SSM: roda o documento no nó de produção ---

resource "aws_ssm_association" "app_metrics_agent" {
  count = local.metrics_enabled ? 1 : 0

  name = aws_ssm_document.app_metrics_agent[0].name

  targets {
    key    = "InstanceIds"
    values = [aws_instance.app.id]
  }

  # Falha na associação deve ser visível no apply (não silenciar erro de config).
  # `wait_for_success_timeout_seconds` é o argumento real de aws_ssm_association
  # (não existe `wait_until_success`); 600s cobre dnf install + fetch-config.
  wait_for_success_timeout_seconds = 600
}

# --- Alarmes de aplicação (métricas que o CW Agent publica de /metrics) ---

# Worker dedicado: birthhub360_worker_up só é reportado pelo processo worker
# (src/bootstrap/workerServer.ts, setWorkerProcessUp). Se o worker morrer, o
# scrape para e a série fica ausente — por isso treat_missing_data=breaching:
# ausência = worker fora do ar OU EXPOSE_METRICS desligado no worker (ambos são
# problema de observabilidade real). SÓ habilitar app_metrics_enabled quando o
# worker roda nesta topologia (ENABLE_QUEUES=true); caso contrário este alarme
# dispara falso positivo — ver README § Cobertura.
resource "aws_cloudwatch_metric_alarm" "app_worker_down" {
  count = local.metrics_enabled ? 1 : 0

  alarm_name          = "${local.name}-app-worker-down"
  comparison_operator = "LessThanThreshold"
  evaluation_periods  = 2
  metric_name         = "birthhub360_worker_up"
  namespace           = local.metrics_namespace
  period              = 300
  statistic           = "Minimum"
  threshold           = 1
  treat_missing_data  = "breaching"
  alarm_description   = "Worker BullMQ dedicado sem reportar birthhub360_worker_up=1 por 10min (processo fora ou /metrics do worker inacessível). Ver RUNBOOK → 'Worker dedicado sem observabilidade'."
  dimensions          = { ClusterName = local.cw_agent_cluster_name, job = "birthhub-worker" }
  alarm_actions       = [aws_sns_topic.alarms.arn]
  ok_actions          = [aws_sns_topic.alarms.arn]

  tags = { Name = "${local.name}-app-worker-down" }
}

# Conexão Redis do papel bullmq: emitida por qualquer processo que registre a
# conexão (app com ENABLE_QUEUES e/ou worker). Um alarme por job de scrape —
# role="bullmq" só existe onde filas estão habilitadas; série ausente em um job
# não é falha (notBreaching), mas valor 0 reportado É falha real de conexão.
resource "aws_cloudwatch_metric_alarm" "app_redis_down" {
  for_each = local.metrics_enabled ? toset(local.metrics_scrape_jobs) : toset([])

  alarm_name          = "${local.name}-app-redis-down-${each.key}"
  comparison_operator = "LessThanThreshold"
  evaluation_periods  = 2
  metric_name         = "redis_connection_up"
  namespace           = local.metrics_namespace
  period              = 300
  statistic           = "Minimum"
  threshold           = 1
  treat_missing_data  = "notBreaching"
  alarm_description   = "Conexão Redis (role=bullmq) reportada como não-ready por 10min no job ${each.key}. Filas podem estar travadas — ver RUNBOOK → 'Fila travada'."
  dimensions          = { ClusterName = local.cw_agent_cluster_name, job = each.key, role = "bullmq" }
  alarm_actions       = [aws_sns_topic.alarms.arn]
  ok_actions          = [aws_sns_topic.alarms.arn]

  tags = { Name = "${local.name}-app-redis-down-${each.key}" }
}

# Pool pg saturado: pg_pool_waiting_requests > 0 sustentado indica fila de
# queries no pool (max 20, ver src/lib/prisma.ts). Equivalente ao DbPoolSaturated
# de alert.rules.yml, por job de scrape (app e worker têm pools próprios).
resource "aws_cloudwatch_metric_alarm" "app_db_pool_saturated" {
  for_each = local.metrics_enabled ? toset(local.metrics_scrape_jobs) : toset([])

  alarm_name          = "${local.name}-app-db-pool-saturated-${each.key}"
  comparison_operator = "GreaterThanThreshold"
  evaluation_periods  = 1
  metric_name         = "pg_pool_waiting_requests"
  namespace           = local.metrics_namespace
  period              = 300
  statistic           = "Maximum"
  threshold           = 0
  treat_missing_data  = "notBreaching"
  alarm_description   = "Pool Postgres (pg.Pool) com requisições em espera (>0) em janela de 5min no job ${each.key} — risco de timeout em cascata. Cruzar com pg_pool_total/idle_connections."
  dimensions          = { ClusterName = local.cw_agent_cluster_name, job = each.key }
  alarm_actions       = [aws_sns_topic.alarms.arn]
  ok_actions          = [aws_sns_topic.alarms.arn]

  tags = { Name = "${local.name}-app-db-pool-saturated-${each.key}" }
}
