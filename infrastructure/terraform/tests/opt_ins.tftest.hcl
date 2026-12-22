# FIX-IAC-AWS-13 (Terra 91): testes nativos do Terraform com provider mockado.
#
# Sem credencial e sem AWS real: mock_provider substitui o provider AWS;
# os runs são command = plan, exceto a fiação dos opt-ins
# (FIX-IAC-AWS-32, command = apply mock). A suíte prova por mock a lógica
# condicional opt-in que antes só era coberta por contract checks de texto
# (tests/unit/infra/terraformBackendLock.test.ts): defaults sem custo,
# cada opt-in criando o recurso esperado e validations rejeitando entrada
# inválida. Nada aqui decide região/topologia/orçamento (DEC-004) nem faz
# plan/apply real.

mock_provider "aws" {
  mock_data "aws_availability_zones" {
    defaults = {
      names = ["sa-east-1a"]
    }
  }

  mock_data "aws_caller_identity" {
    defaults = {
      account_id = "123456789012"
    }
  }

  mock_data "aws_ami" {
    defaults = {
      id = "ami-0123456789abcdef0"
    }
  }

  mock_data "aws_iam_policy_document" {
    defaults = {
      json = "{\"Version\":\"2012-10-17\",\"Statement\":[]}"
    }
  }

  mock_data "aws_partition" {
    defaults = {
      partition = "aws"
    }
  }

  mock_data "aws_kms_alias" {
    defaults = {
      target_key_arn = "arn:aws:kms:sa-east-1:123456789012:key/00000000-0000-0000-0000-000000000000"
    }
  }

  # IDs/ARNs fixos para a fiação dos opt-ins (FIX-IAC-AWS-32): sem eles,
  # trocar o alvo de uma associação/policy/alarme passaria despercebido
  # porque o mock geraria valores opacos por recurso. Instâncias que
  # compartilham o tipo (subnet/route table públicas × privadas, roles)
  # ganham override próprio no run de fiação.
  mock_resource "aws_vpc" {
    defaults = { id = "vpc-0123456789abcdef0" }
  }

  mock_resource "aws_subnet" {
    defaults = { id = "subnet-0123456789abcdef0" }
  }

  mock_resource "aws_route_table" {
    defaults = { id = "rtb-0123456789abcdef0" }
  }

  mock_resource "aws_instance" {
    defaults = {
      id  = "i-0123456789abcdef0"
      arn = "arn:aws:ec2:sa-east-1:123456789012:instance/i-0123456789abcdef0"
    }
  }

  mock_resource "aws_iam_role" {
    defaults = {
      arn = "arn:aws:iam::123456789012:role/birthhub-360-prod-mock"
    }
  }

  mock_resource "aws_sns_topic" {
    defaults = {
      arn = "arn:aws:sns:sa-east-1:123456789012:birthhub-360-prod-alarms"
    }
  }

  mock_resource "aws_cloudwatch_log_group" {
    defaults = {
      arn = "arn:aws:logs:sa-east-1:123456789012:log-group:/aws/vpc/flow-logs/birthhub-360-prod"
    }
  }
}

# --- Defaults: nenhum opt-in ligado, nenhum custo por default -------------

run "defaults_sem_opt_ins" {
  command = plan

  assert {
    condition     = length(aws_budgets_budget.monthly) == 0
    error_message = "budget não deve existir sem budget_limit_amount + alarm_email"
  }

  assert {
    condition     = length(aws_sns_topic_subscription.email) == 0
    error_message = "assinatura SNS não deve existir sem alarm_email"
  }

  assert {
    condition = (
      length(aws_subnet.private) == 0 &&
      length(aws_route_table.private) == 0 &&
      length(aws_route_table_association.private) == 0
    )
    error_message = "subnet privada é opt-in e não deve existir por default"
  }

  assert {
    condition = (
      length(aws_cloudwatch_log_group.vpc_flow_logs) == 0 &&
      length(aws_iam_role.vpc_flow_logs) == 0 &&
      length(aws_iam_role_policy.vpc_flow_logs_write) == 0 &&
      length(aws_flow_log.main) == 0
    )
    error_message = "VPC Flow Logs é opt-in (custo) e não deve existir por default"
  }

  assert {
    condition = (
      length(aws_iam_role_policy.app_metrics_token_read) == 0 &&
      length(aws_ssm_document.app_metrics_agent) == 0 &&
      length(aws_ssm_association.app_metrics_agent) == 0 &&
      length(aws_cloudwatch_metric_alarm.app_worker_down) == 0 &&
      length(aws_cloudwatch_metric_alarm.app_redis_down) == 0 &&
      length(aws_cloudwatch_metric_alarm.app_db_pool_saturated) == 0
    )
    error_message = "app-metrics é opt-in e não deve criar recurso algum por default"
  }

  assert {
    condition     = one(one(aws_s3_bucket_server_side_encryption_configuration.backups.rule).apply_server_side_encryption_by_default).sse_algorithm == "AES256"
    error_message = "bucket de backups deve usar AES256 por default (KMS é opt-in)"
  }

  assert {
    condition     = one(aws_s3_bucket_server_side_encryption_configuration.backups.rule).bucket_key_enabled == false
    error_message = "bucket key do KMS deve ficar desligada por default"
  }

  # kms_key_arn do cofre é Optional+Computed: com null no config o valor só
  # é conhecido após apply, então o default é provado pela variável vazia e
  # o opt-in pelo run kms_opt_ins, não por assert aqui.

  assert {
    condition     = aws_instance.app.monitoring == false && aws_instance.app.disable_api_termination == false
    error_message = "monitoramento detalhado e proteção de término são opt-in"
  }

  assert {
    condition     = !anytrue([for r in aws_security_group.app.ingress : r.from_port == 22])
    error_message = "SSH não deve ter regra de ingress sem allowed_ssh_cidr"
  }

  assert {
    condition     = length(aws_security_group.app.egress) == 1 && one(aws_security_group.app.egress).protocol == "-1"
    error_message = "egress total é o default atual (restrito é opt-in)"
  }
}

# --- Orçamento: exige limite E e-mail --------------------------------------

run "budget_com_limite_e_email" {
  command = plan

  variables {
    budget_limit_amount = "10"
    alarm_email         = "alertas@example.com"
  }

  assert {
    condition     = length(aws_budgets_budget.monthly) == 1
    error_message = "budget deve ser criado com limite + e-mail definidos"
  }

  assert {
    condition     = aws_budgets_budget.monthly[0].limit_amount == "10" && aws_budgets_budget.monthly[0].limit_unit == "USD" && aws_budgets_budget.monthly[0].time_unit == "MONTHLY"
    error_message = "budget mensal em USD com o limite configurado"
  }

  assert {
    condition     = length(aws_budgets_budget.monthly[0].notification) == 4
    error_message = "budget deve ter 4 notificações (10/50/90 ACTUAL + 90 FORECASTED)"
  }

  assert {
    condition     = toset([for n in aws_budgets_budget.monthly[0].notification : n.threshold]) == toset([10, 50, 90])
    error_message = "thresholds do budget devem ser 10/50/90%"
  }

  assert {
    condition     = length(aws_sns_topic_subscription.email) == 1 && aws_sns_topic_subscription.email[0].endpoint == "alertas@example.com"
    error_message = "alarm_email deve assinar o tópico SNS de alarmes"
  }
}

run "budget_so_limite_sem_email_nao_cria" {
  command = plan

  variables {
    budget_limit_amount = "10"
  }

  assert {
    condition     = length(aws_budgets_budget.monthly) == 0
    error_message = "budget sem alarm_email não deve ser criado (alertas mudos)"
  }
}

# --- Rede opt-ins: subnet privada + flow logs ------------------------------

run "rede_opt_ins" {
  command = plan

  variables {
    private_subnet_enabled = true
    vpc_flow_logs_enabled  = true
  }

  assert {
    condition = (
      length(aws_subnet.private) == 1 &&
      aws_subnet.private[0].cidr_block == "10.42.2.0/24" &&
      aws_subnet.private[0].map_public_ip_on_launch == false &&
      length(aws_route_table.private) == 1 &&
      length(aws_route_table_association.private) == 1
    )
    error_message = "subnet privada opt-in sem IP público, com route table própria"
  }

  # route da route table privada é Optional+Computed: sem rota no config o
  # conjunto só é conhecido após apply; a ausência de bloco route no código
  # é coberta pelo contract check que lê o bloco do recurso
  # (FIX-IAC-AWS-27), não por assert aqui.

  assert {
    condition = (
      length(aws_flow_log.main) == 1 &&
      aws_flow_log.main[0].traffic_type == "ALL" &&
      length(aws_cloudwatch_log_group.vpc_flow_logs) == 1 &&
      aws_cloudwatch_log_group.vpc_flow_logs[0].retention_in_days == 30 &&
      length(aws_iam_role.vpc_flow_logs) == 1 &&
      length(aws_iam_role_policy.vpc_flow_logs_write) == 1
    )
    error_message = "flow logs opt-in com log group, role e policy próprios"
  }
}

# --- KMS opt-ins ------------------------------------------------------------

run "kms_opt_ins" {
  command = plan

  variables {
    s3_kms_enabled     = true
    backup_kms_key_arn = "arn:aws:kms:sa-east-1:123456789012:key/11111111-1111-1111-1111-111111111111"
  }

  assert {
    condition     = one(one(aws_s3_bucket_server_side_encryption_configuration.backups.rule).apply_server_side_encryption_by_default).sse_algorithm == "aws:kms"
    error_message = "s3_kms_enabled deve trocar AES256 por SSE-KMS"
  }

  assert {
    condition     = one(one(aws_s3_bucket_server_side_encryption_configuration.backups.rule).apply_server_side_encryption_by_default).kms_master_key_id == "alias/aws/s3"
    error_message = "SSE-KMS deve usar a chave gerenciada alias/aws/s3"
  }

  assert {
    condition     = one(aws_s3_bucket_server_side_encryption_configuration.backups.rule).bucket_key_enabled == true
    error_message = "bucket key deve ligar junto do SSE-KMS"
  }

  assert {
    condition     = aws_backup_vault.main.kms_key_arn == "arn:aws:kms:sa-east-1:123456789012:key/11111111-1111-1111-1111-111111111111"
    error_message = "cofre de backup deve usar a chave KMS configurada"
  }
}

# --- App-metrics opt-in ------------------------------------------------------

run "app_metrics_opt_in" {
  command = plan

  variables {
    app_metrics_enabled = true
  }

  assert {
    condition = (
      length(aws_iam_role_policy.app_metrics_token_read) == 1 &&
      length(aws_ssm_document.app_metrics_agent) == 1 &&
      length(aws_ssm_association.app_metrics_agent) == 1 &&
      length(aws_cloudwatch_metric_alarm.app_worker_down) == 1
    )
    error_message = "app-metrics ligado deve criar policy, documento/associação SSM e alarme do worker"
  }

  assert {
    condition     = length(aws_cloudwatch_metric_alarm.app_redis_down) == 2 && length(aws_cloudwatch_metric_alarm.app_db_pool_saturated) == 2
    error_message = "alarmes Redis/DB devem existir um por job de scrape (app + worker)"
  }
}

# FIX-IAC-AWS-43 (Terra 91): defaults implicitos dos recursos opt-in
# declarados e assertivados. A FIX-IAC-AWS-42 cobriu alarmes da EC2 e
# roles app/Backup, mas os alarmes de aplicacao (app-metrics) e os
# recursos de Flow Logs ficaram sem: desligar as acoes dos alarmes de
# app, afrouxar datapoints, alongar a sessao da role de flow logs,
# trocar a classe do log group ou encurtar a agregacao passaria
# despercebido. Valores iguais aos defaults vigentes.
run "opt_ins_defaults_explicitos" {
  command = plan

  variables {
    app_metrics_enabled   = true
    vpc_flow_logs_enabled = true
  }

  assert {
    condition = (
      aws_cloudwatch_metric_alarm.app_worker_down[0].actions_enabled == true &&
      alltrue([for a in values(aws_cloudwatch_metric_alarm.app_redis_down) : a.actions_enabled]) &&
      alltrue([for a in values(aws_cloudwatch_metric_alarm.app_db_pool_saturated) : a.actions_enabled])
    )
    error_message = "alarmes de aplicacao com acoes ligadas (desligar calaria o SNS)"
  }

  assert {
    condition = (
      aws_cloudwatch_metric_alarm.app_worker_down[0].datapoints_to_alarm == aws_cloudwatch_metric_alarm.app_worker_down[0].evaluation_periods &&
      alltrue([for a in values(aws_cloudwatch_metric_alarm.app_redis_down) : a.datapoints_to_alarm == a.evaluation_periods]) &&
      alltrue([for a in values(aws_cloudwatch_metric_alarm.app_db_pool_saturated) : a.datapoints_to_alarm == a.evaluation_periods])
    )
    error_message = "datapoints_to_alarm igual a evaluation_periods nos alarmes de aplicacao"
  }

  assert {
    condition = (
      length(aws_cloudwatch_metric_alarm.app_worker_down[0].insufficient_data_actions) == 0 &&
      alltrue([for a in values(aws_cloudwatch_metric_alarm.app_redis_down) : length(a.insufficient_data_actions) == 0]) &&
      alltrue([for a in values(aws_cloudwatch_metric_alarm.app_db_pool_saturated) : length(a.insufficient_data_actions) == 0])
    )
    error_message = "alarmes de aplicacao sem acao em INSUFFICIENT_DATA (default explicito, FIX-IAC-AWS-51)"
  }

  assert {
    condition = (
      aws_cloudwatch_metric_alarm.app_worker_down[0].evaluate_low_sample_count_percentiles == "evaluate" &&
      alltrue([for a in values(aws_cloudwatch_metric_alarm.app_redis_down) : a.evaluate_low_sample_count_percentiles == "evaluate"]) &&
      alltrue([for a in values(aws_cloudwatch_metric_alarm.app_db_pool_saturated) : a.evaluate_low_sample_count_percentiles == "evaluate"])
    )
    error_message = "alarmes de aplicacao avaliando percentil com poucas amostras (default explicito, FIX-IAC-AWS-56)"
  }

  assert {
    condition = (
      aws_iam_role.vpc_flow_logs[0].max_session_duration == 3600 &&
      aws_iam_role.vpc_flow_logs[0].path == "/" &&
      aws_iam_role.vpc_flow_logs[0].force_detach_policies == false
    )
    error_message = "role de flow logs com sessao de 1h, path raiz e sem detach forcado"
  }

  assert {
    condition = (
      aws_cloudwatch_log_group.vpc_flow_logs[0].log_group_class == "STANDARD" &&
      aws_cloudwatch_log_group.vpc_flow_logs[0].skip_destroy == false &&
      aws_flow_log.main[0].max_aggregation_interval == 600
    )
    error_message = "log group standard sem skip_destroy e agregacao de flow logs de 10min"
  }

  assert {
    condition = (
      aws_ssm_association.app_metrics_agent[0].compliance_severity == "UNSPECIFIED" &&
      aws_ssm_association.app_metrics_agent[0].apply_only_at_cron_interval == false
    )
    error_message = "associacao SSM sem severidade de compliance e fora de janela cron (default explicito, FIX-IAC-AWS-52)"
  }

  assert {
    condition = (
      aws_ssm_association.app_metrics_agent[0].document_version == "$DEFAULT" &&
      aws_ssm_association.app_metrics_agent[0].sync_compliance == "AUTO" &&
      length(aws_ssm_association.app_metrics_agent[0].parameters) == 0
    )
    error_message = "associacao SSM na versao padrao do documento, sync AUTO e sem parametros (default explicito, FIX-IAC-AWS-55)"
  }

  assert {
    condition     = aws_flow_log.main[0].log_format == "$${version} $${account-id} $${interface-id} $${srcaddr} $${dstaddr} $${srcport} $${dstport} $${protocol} $${packets} $${bytes} $${start} $${end} $${action} $${log-status}"
    error_message = "flow log no formato padrao v2, sem campos extras (default explicito, FIX-IAC-AWS-54)"
  }

  assert {
    condition = (
      aws_ssm_association.app_metrics_agent[0].schedule_expression == null &&
      aws_ssm_association.app_metrics_agent[0].association_name == null &&
      aws_ssm_association.app_metrics_agent[0].max_concurrency == null &&
      aws_ssm_association.app_metrics_agent[0].max_errors == null &&
      aws_ssm_document.app_metrics_agent[0].target_type == null &&
      aws_ssm_document.app_metrics_agent[0].version_name == null
    )
    error_message = "associacao SSM sem agenda/nome/tetos e documento sem target_type/version_name (default explicito, FIX-IAC-AWS-59)"
  }

  assert {
    condition = (
      aws_cloudwatch_log_group.vpc_flow_logs[0].kms_key_id == null &&
      aws_flow_log.main[0].deliver_cross_account_role == null &&
      aws_iam_role.vpc_flow_logs[0].permissions_boundary == null &&
      aws_iam_role.vpc_flow_logs[0].description == null
    )
    error_message = "flow logs sem KMS proprio nem entrega cross-account e role sem boundary/description (default explicito, FIX-IAC-AWS-59)"
  }

  assert {
    condition = (
      aws_cloudwatch_metric_alarm.app_worker_down[0].unit == null &&
      aws_cloudwatch_metric_alarm.app_worker_down[0].extended_statistic == null &&
      aws_cloudwatch_metric_alarm.app_worker_down[0].threshold_metric_id == null &&
      alltrue([for a in values(aws_cloudwatch_metric_alarm.app_redis_down) : a.unit == null && a.extended_statistic == null && a.threshold_metric_id == null]) &&
      alltrue([for a in values(aws_cloudwatch_metric_alarm.app_db_pool_saturated) : a.unit == null && a.extended_statistic == null && a.threshold_metric_id == null])
    )
    error_message = "alarmes de aplicacao de metrica simples, sem unit/extended_statistic/threshold_metric_id (default explicito, FIX-IAC-AWS-59)"
  }

  assert {
    condition = (
      aws_flow_log.main[0].eni_id == null &&
      aws_flow_log.main[0].transit_gateway_id == null &&
      aws_flow_log.main[0].transit_gateway_attachment_id == null
    )
    error_message = "Flow Log da VPC inteira, sem ENI nem Transit Gateway (ausencia explicita, FIX-IAC-AWS-62)"
  }

  assert {
    condition = (
      length(aws_cloudwatch_metric_alarm.app_worker_down[0].metric_query) == 0 &&
      alltrue([for a in values(aws_cloudwatch_metric_alarm.app_redis_down) : length(a.metric_query) == 0]) &&
      alltrue([for a in values(aws_cloudwatch_metric_alarm.app_db_pool_saturated) : length(a.metric_query) == 0])
    )
    error_message = "alarmes de aplicacao de metrica simples, sem metric_query (ausencia explicita, FIX-IAC-AWS-63)"
  }

  assert {
    condition = (
      aws_ssm_association.app_metrics_agent[0].automation_target_parameter_name == null &&
      length(aws_ssm_document.app_metrics_agent[0].attachments_source) == 0
    )
    error_message = "associacao SSM sem parametro de alvo de automacao e documento sem anexo externo (ausencia explicita, FIX-IAC-AWS-63)"
  }

  assert {
    condition = (
      length(aws_iam_role.vpc_flow_logs[0].inline_policy) == 0 &&
      data.aws_iam_policy_document.vpc_flow_logs_assume[0].source_json == null &&
      data.aws_iam_policy_document.vpc_flow_logs_assume[0].override_json == null &&
      data.aws_iam_policy_document.vpc_flow_logs_assume[0].policy_id == null &&
      data.aws_iam_policy_document.vpc_flow_logs_write[0].source_json == null &&
      data.aws_iam_policy_document.vpc_flow_logs_write[0].override_json == null &&
      data.aws_iam_policy_document.vpc_flow_logs_write[0].policy_id == null &&
      data.aws_iam_policy_document.app_metrics_token_read[0].source_json == null &&
      data.aws_iam_policy_document.app_metrics_token_read[0].override_json == null &&
      data.aws_iam_policy_document.app_metrics_token_read[0].policy_id == null
    )
    error_message = "role de flow logs sem inline_policy e documentos de policy dos opt-ins sem source/override/policy_id (ausencia explicita, FIX-IAC-AWS-63)"
  }
}

# FIX-IAC-AWS-47 (Terra 91): defaults implicitos dos alertas de custo e
# de e-mail declarados e assertivados. O budget nao declarava cost_types
# (excluir credito/imposto ou trocar para amortizado/blended mudaria a
# base dos alertas 10/50/90%) e a assinatura SNS nao declarava entrega/
# confirmacao. Valores iguais aos defaults vigentes; DEC-004 intocada
# (budget segue exigindo limite + e-mail, assinatura segue opt-in).
run "opt_ins_defaults_explicitos_budget_sns" {
  command = plan

  variables {
    budget_limit_amount = "10"
    alarm_email         = "alertas@example.com"
  }

  assert {
    condition = (
      one(aws_budgets_budget.monthly[0].cost_types).include_credit == true &&
      one(aws_budgets_budget.monthly[0].cost_types).include_discount == true &&
      one(aws_budgets_budget.monthly[0].cost_types).include_other_subscription == true &&
      one(aws_budgets_budget.monthly[0].cost_types).include_recurring == true &&
      one(aws_budgets_budget.monthly[0].cost_types).include_refund == true &&
      one(aws_budgets_budget.monthly[0].cost_types).include_subscription == true &&
      one(aws_budgets_budget.monthly[0].cost_types).include_support == true &&
      one(aws_budgets_budget.monthly[0].cost_types).include_tax == true &&
      one(aws_budgets_budget.monthly[0].cost_types).include_upfront == true
    )
    error_message = "budget inclui todos os componentes de custo na base dos alertas"
  }

  assert {
    condition = (
      one(aws_budgets_budget.monthly[0].cost_types).use_amortized == false &&
      one(aws_budgets_budget.monthly[0].cost_types).use_blended == false
    )
    error_message = "budget sem custo amortizado nem blended (base padrao)"
  }

  assert {
    condition = (
      aws_sns_topic_subscription.email[0].raw_message_delivery == false &&
      aws_sns_topic_subscription.email[0].endpoint_auto_confirms == false &&
      aws_sns_topic_subscription.email[0].confirmation_timeout_in_minutes == 1
    )
    error_message = "assinatura SNS com envelope padrao, confirmacao manual e timeout de 1min"
  }

  assert {
    condition     = alltrue([for n in aws_budgets_budget.monthly[0].notification : length(n.subscriber_sns_topic_arns) == 0])
    error_message = "alertas do budget so por e-mail, sem topico SNS (default explicito, FIX-IAC-AWS-53)"
  }

  assert {
    condition     = aws_sns_topic_subscription.email[0].filter_policy_scope == "MessageAttributes"
    error_message = "assinatura SNS com escopo de filtro sobre atributos da mensagem (default explicito, FIX-IAC-AWS-52)"
  }

  assert {
    condition = (
      aws_sns_topic_subscription.email[0].filter_policy == null &&
      aws_sns_topic_subscription.email[0].redrive_policy == null &&
      aws_sns_topic_subscription.email[0].delivery_policy == null &&
      aws_sns_topic_subscription.email[0].subscription_role_arn == null
    )
    error_message = "assinatura SNS sem filtro, DLQ, delivery policy nem role propria (default explicito, FIX-IAC-AWS-59)"
  }

  assert {
    condition = (
      aws_budgets_budget.monthly[0].time_period_end == null &&
      aws_sns_topic_subscription.email[0].replay_policy == null
    )
    error_message = "budget mensal sem data de fim e assinatura SNS sem replay policy (ausencia explicita, FIX-IAC-AWS-62)"
  }
}

# --- SG: SSH restrito + egress restrito -------------------------------------

run "ssh_e_egress_restritos" {
  command = plan

  variables {
    allowed_ssh_cidr = "203.0.113.10/32"
    restrict_egress  = true
  }

  assert {
    condition     = anytrue([for r in aws_security_group.app.ingress : r.from_port == 22 && contains(r.cidr_blocks, "203.0.113.10/32")])
    error_message = "allowed_ssh_cidr deve criar regra SSH só para o CIDR configurado"
  }

  assert {
    condition     = !anytrue([for r in aws_security_group.app.egress : r.protocol == "-1"])
    error_message = "egress restrito não deve manter a regra de saída total"
  }

  assert {
    condition     = toset([for r in aws_security_group.app.egress : r.from_port]) == toset([53, 80, 443, 123, 587])
    error_message = "egress restrito libera só DNS/HTTP/HTTPS/NTP/SMTP"
  }

  assert {
    condition     = length(aws_security_group.app.egress) == 6
    error_message = "egress restrito tem 6 regras (DNS udp+tcp, HTTP, HTTPS, NTP, SMTP)"
  }
}

# FIX-IAC-AWS-39 (Terra 91): exposição completa do modo restrito. O run
# acima só conferia portas/contagem: trocar o protocolo de uma regra
# (DNS udp→tcp), alargar a faixa de portas, abrir IPv6/prefix list/
# security group/self ou afrouxar a regra SSH passaria despercebido —
# superfície maior que a declarada sem teste reprovar (mesma lacuna que a
# FIX-IAC-AWS-36 fechou no modo default).
run "ssh_e_egress_restritos_exposicao_completa" {
  command = plan

  variables {
    allowed_ssh_cidr = "203.0.113.10/32"
    restrict_egress  = true
  }

  assert {
    condition = toset([
      for r in aws_security_group.app.egress :
      "${r.from_port}/${r.to_port}/${r.protocol}/${r.description}/${join(",", sort(tolist(r.cidr_blocks)))}"
      ]) == toset([
      "53/53/udp/DNS UDP/0.0.0.0/0",
      "53/53/tcp/DNS TCP/0.0.0.0/0",
      "80/80/tcp/HTTP (pacotes/ACME)/0.0.0.0/0",
      "443/443/tcp/HTTPS (APIs/integracoes)/0.0.0.0/0",
      "123/123/udp/NTP/0.0.0.0/0",
      "587/587/tcp/SMTP submission/0.0.0.0/0",
    ])
    error_message = "egress restrito é exatamente DNS/HTTP/HTTPS/NTP/SMTP, porta única, protocolo e descrição exatos, só IPv4 total"
  }

  assert {
    condition = alltrue([
      for r in aws_security_group.app.egress :
      length(coalesce(r.ipv6_cidr_blocks, [])) == 0 &&
      length(coalesce(r.prefix_list_ids, [])) == 0 &&
      length(coalesce(r.security_groups, [])) == 0 &&
      coalesce(r.self, false) == false
    ])
    error_message = "egress restrito sem IPv6, prefix list, security group de destino nem regra self"
  }

  assert {
    condition = (
      length(aws_security_group.app.ingress) == 3 &&
      length([for r in aws_security_group.app.ingress : r if r.from_port == 22]) == 1 &&
      one([for r in aws_security_group.app.ingress : r if r.from_port == 22]).to_port == 22 &&
      one([for r in aws_security_group.app.ingress : r if r.from_port == 22]).protocol == "tcp" &&
      one([for r in aws_security_group.app.ingress : r if r.from_port == 22]).description == "SSH restrito" &&
      toset(one([for r in aws_security_group.app.ingress : r if r.from_port == 22]).cidr_blocks) == toset(["203.0.113.10/32"]) &&
      length(coalesce(one([for r in aws_security_group.app.ingress : r if r.from_port == 22]).ipv6_cidr_blocks, [])) == 0 &&
      length(coalesce(one([for r in aws_security_group.app.ingress : r if r.from_port == 22]).prefix_list_ids, [])) == 0 &&
      length(coalesce(one([for r in aws_security_group.app.ingress : r if r.from_port == 22]).security_groups, [])) == 0 &&
      coalesce(one([for r in aws_security_group.app.ingress : r if r.from_port == 22]).self, false) == false
    )
    error_message = "SSH restrito é regra única TCP 22 só para o CIDR configurado, sem canal lateral; ingress total segue 80/443/22"
  }
}

# --- EC2 opt-ins --------------------------------------------------------------

run "ec2_opt_ins" {
  command = plan

  variables {
    ec2_termination_protection = true
    ec2_detailed_monitoring    = true
  }

  assert {
    condition     = aws_instance.app.disable_api_termination == true && aws_instance.app.monitoring == true
    error_message = "opt-ins da EC2 devem refletir na instância"
  }

  assert {
    condition     = one(aws_instance.app.metadata_options).http_tokens == "required"
    error_message = "IMDSv2 continua obrigatório"
  }

  assert {
    condition     = one(aws_instance.app.root_block_device).encrypted == true
    error_message = "volume raiz continua criptografado"
  }
}

# --- Validations: entrada inválida é rejeitada -------------------------------

run "validation_ssh_publico_rejeitado" {
  command = plan

  variables {
    allowed_ssh_cidr = "0.0.0.0/0"
  }

  expect_failures = [var.allowed_ssh_cidr]
}

run "validation_portas_iguais_rejeitadas" {
  command = plan

  variables {
    app_metrics_app_port    = "3006"
    app_metrics_worker_port = "3006"
  }

  expect_failures = [var.app_metrics_worker_port]
}

run "validation_regiao_malformada_rejeitada" {
  command = plan

  variables {
    aws_region = "SAO_PAULO"
  }

  expect_failures = [var.aws_region]
}

run "validation_budget_invalido_rejeitado" {
  command = plan

  variables {
    budget_limit_amount = "dez"
  }

  expect_failures = [var.budget_limit_amount]
}

run "validation_scrape_fora_da_faixa_rejeitado" {
  command = plan

  variables {
    app_metrics_scrape_interval_seconds = 30
  }

  expect_failures = [var.app_metrics_scrape_interval_seconds]
}

# FIX-IAC-AWS-32 (Terra 91): fiação dos opt-ins ligados. Os runs acima
# provam existência/contagem de cada opt-in, mas nenhum alvo era
# conferido: a associação privada podia ligar subnet/route table
# erradas, o Flow Log podia mirar outra VPC/log group/role, a policy do
# token podia liberar outro parâmetro, a associação SSM podia rodar em
# outra instância, os alarmes de aplicação podiam observar dimensão
# errada ou ficar mudos e as notificações do budget podiam ir para
# outro e-mail — tudo sem teste reprovar. command = apply mock (state
# simulado local, sem credencial/AWS) porque IDs/ARNs computados não
# são conhecidos em plano no Terraform 1.9.8. O mock não prova recurso
# real, IAM efetiva, entrega de alarme nem custo na AWS.
run "opt_ins_fiacao" {
  command = apply

  variables {
    private_subnet_enabled = true
    vpc_flow_logs_enabled  = true
    app_metrics_enabled    = true
    budget_limit_amount    = "10"
    alarm_email            = "alertas@example.com"
  }

  override_resource {
    target = aws_subnet.private[0]
    values = { id = "subnet-11111111111111111" }
  }

  override_resource {
    target = aws_route_table.private[0]
    values = { id = "rtb-11111111111111111" }
  }

  override_resource {
    target = aws_iam_role.vpc_flow_logs[0]
    values = {
      arn = "arn:aws:iam::123456789012:role/birthhub-360-prod-vpc-flow-logs-role"
    }
  }

  assert {
    condition = (
      aws_subnet.private[0].vpc_id == aws_vpc.main.id &&
      aws_subnet.private[0].availability_zone == "sa-east-1a" &&
      aws_route_table.private[0].vpc_id == aws_vpc.main.id &&
      aws_route_table_association.private[0].subnet_id == "subnet-11111111111111111" &&
      aws_route_table_association.private[0].route_table_id == "rtb-11111111111111111"
    )
    error_message = "subnet privada e route table privada na VPC principal, associadas entre si"
  }

  assert {
    condition = (
      aws_cloudwatch_log_group.vpc_flow_logs[0].name == "/aws/vpc/flow-logs/birthhub-360-prod" &&
      aws_iam_role.vpc_flow_logs[0].name == "birthhub-360-prod-vpc-flow-logs-role" &&
      data.aws_iam_policy_document.vpc_flow_logs_assume[0].version == "2012-10-17" &&
      one(data.aws_iam_policy_document.vpc_flow_logs_assume[0].statement).effect == "Allow" &&
      length(data.aws_iam_policy_document.vpc_flow_logs_assume[0].statement) == 1 &&
      contains(one(data.aws_iam_policy_document.vpc_flow_logs_assume[0].statement).actions, "sts:AssumeRole") &&
      one(one(data.aws_iam_policy_document.vpc_flow_logs_assume[0].statement).principals).type == "Service" &&
      contains(one(one(data.aws_iam_policy_document.vpc_flow_logs_assume[0].statement).principals).identifiers, "vpc-flow-logs.amazonaws.com")
    )
    error_message = "assume-role dos Flow Logs é só do serviço vpc-flow-logs, com log group próprio"
  }

  assert {
    condition = (
      data.aws_iam_policy_document.vpc_flow_logs_write[0].version == "2012-10-17" &&
      one(data.aws_iam_policy_document.vpc_flow_logs_write[0].statement).effect == "Allow" &&
      length(data.aws_iam_policy_document.vpc_flow_logs_write[0].statement) == 1 &&
      one(data.aws_iam_policy_document.vpc_flow_logs_write[0].statement).sid == "WriteFlowLogs" &&
      toset(one(data.aws_iam_policy_document.vpc_flow_logs_write[0].statement).actions) == toset([
        "logs:CreateLogStream",
        "logs:PutLogEvents",
        "logs:DescribeLogGroups",
        "logs:DescribeLogStreams",
      ]) &&
      toset(one(data.aws_iam_policy_document.vpc_flow_logs_write[0].statement).resources) == toset(["${aws_cloudwatch_log_group.vpc_flow_logs[0].arn}:*"]) &&
      aws_iam_role_policy.vpc_flow_logs_write[0].name == "birthhub-360-prod-vpc-flow-logs-write" &&
      aws_iam_role_policy.vpc_flow_logs_write[0].role == aws_iam_role.vpc_flow_logs[0].name &&
      aws_iam_role_policy.vpc_flow_logs_write[0].policy == data.aws_iam_policy_document.vpc_flow_logs_write[0].json
    )
    error_message = "policy de escrita dos Flow Logs só no log group próprio, ligada à role dos Flow Logs"
  }

  assert {
    condition = (
      aws_flow_log.main[0].vpc_id == aws_vpc.main.id &&
      aws_flow_log.main[0].log_destination_type == "cloud-watch-logs" &&
      aws_flow_log.main[0].log_destination == aws_cloudwatch_log_group.vpc_flow_logs[0].arn &&
      aws_flow_log.main[0].iam_role_arn == "arn:aws:iam::123456789012:role/birthhub-360-prod-vpc-flow-logs-role" &&
      length(aws_flow_log.main[0].destination_options) == 0
    )
    error_message = "Flow Log da VPC principal para o log group próprio, com a role dos Flow Logs"
  }

  assert {
    condition = (
      data.aws_iam_policy_document.app_metrics_token_read[0].version == "2012-10-17" &&
      alltrue([for s in data.aws_iam_policy_document.app_metrics_token_read[0].statement : s.effect == "Allow"]) &&
      length(data.aws_iam_policy_document.app_metrics_token_read[0].statement) == 2 &&
      toset(one([for s in data.aws_iam_policy_document.app_metrics_token_read[0].statement : s if s.sid == "ReadMetricsOperatorToken"]).actions) == toset(["ssm:GetParameter"]) &&
      toset(one([for s in data.aws_iam_policy_document.app_metrics_token_read[0].statement : s if s.sid == "ReadMetricsOperatorToken"]).resources) == toset(["arn:aws:ssm:sa-east-1:123456789012:parameter/birthhub-360-prod/app-metrics/operator-token"]) &&
      toset(one([for s in data.aws_iam_policy_document.app_metrics_token_read[0].statement : s if s.sid == "DecryptSsmManagedKey"]).actions) == toset(["kms:Decrypt"]) &&
      toset(one([for s in data.aws_iam_policy_document.app_metrics_token_read[0].statement : s if s.sid == "DecryptSsmManagedKey"]).resources) == toset(["arn:aws:kms:sa-east-1:123456789012:key/00000000-0000-0000-0000-000000000000"]) &&
      aws_iam_role_policy.app_metrics_token_read[0].name == "birthhub-360-prod-app-metrics-token-read" &&
      aws_iam_role_policy.app_metrics_token_read[0].role == aws_iam_role.app.name &&
      aws_iam_role_policy.app_metrics_token_read[0].policy == data.aws_iam_policy_document.app_metrics_token_read[0].json
    )
    error_message = "role da app só lê o SecureString do token de métricas e decifra a chave aws/ssm"
  }

  assert {
    condition = (
      aws_ssm_document.app_metrics_agent[0].name == "birthhub-360-prod-app-metrics-agent" &&
      aws_ssm_document.app_metrics_agent[0].document_type == "Command" &&
      aws_ssm_document.app_metrics_agent[0].document_format == "YAML" &&
      length(aws_ssm_document.app_metrics_agent[0].permissions) == 0 &&
      strcontains(aws_ssm_document.app_metrics_agent[0].content, "birthhub-360-prod/app-metrics/operator-token") &&
      strcontains(aws_ssm_document.app_metrics_agent[0].content, "127.0.0.1:3005") &&
      strcontains(aws_ssm_document.app_metrics_agent[0].content, "127.0.0.1:3006") &&
      strcontains(aws_ssm_document.app_metrics_agent[0].content, "scrape_interval: 60s") &&
      strcontains(aws_ssm_document.app_metrics_agent[0].content, "BirthHub360/App")
    )
    error_message = "documento SSM lê o token pelo nome e faz scrape de app/worker para BirthHub360/App"
  }

  assert {
    condition = (
      aws_ssm_association.app_metrics_agent[0].name == aws_ssm_document.app_metrics_agent[0].name &&
      length(aws_ssm_association.app_metrics_agent[0].targets) == 1 &&
      one(aws_ssm_association.app_metrics_agent[0].targets).key == "InstanceIds" &&
      toset(one(aws_ssm_association.app_metrics_agent[0].targets).values) == toset([aws_instance.app.id]) &&
      aws_ssm_association.app_metrics_agent[0].wait_for_success_timeout_seconds == 600 &&
      length(aws_ssm_association.app_metrics_agent[0].output_location) == 0
    )
    error_message = "associação SSM roda o documento do agente só na EC2 da app, aguardando sucesso"
  }

  assert {
    condition = (
      aws_cloudwatch_metric_alarm.app_worker_down[0].alarm_name == "birthhub-360-prod-app-worker-down" &&
      aws_cloudwatch_metric_alarm.app_worker_down[0].metric_name == "birthhub360_worker_up" &&
      aws_cloudwatch_metric_alarm.app_worker_down[0].namespace == "BirthHub360/App" &&
      aws_cloudwatch_metric_alarm.app_worker_down[0].comparison_operator == "LessThanThreshold" &&
      aws_cloudwatch_metric_alarm.app_worker_down[0].threshold == 1 &&
      aws_cloudwatch_metric_alarm.app_worker_down[0].evaluation_periods == 2 &&
      aws_cloudwatch_metric_alarm.app_worker_down[0].period == 300 &&
      aws_cloudwatch_metric_alarm.app_worker_down[0].statistic == "Minimum" &&
      aws_cloudwatch_metric_alarm.app_worker_down[0].treat_missing_data == "breaching" &&
      aws_cloudwatch_metric_alarm.app_worker_down[0].dimensions == tomap({ ClusterName = "birthhub360-app", job = "birthhub-worker" }) &&
      aws_cloudwatch_metric_alarm.app_worker_down[0].alarm_actions == toset([aws_sns_topic.alarms.arn]) &&
      aws_cloudwatch_metric_alarm.app_worker_down[0].ok_actions == toset([aws_sns_topic.alarms.arn])
    )
    error_message = "alarme do worker observa birthhub360_worker_up do job worker e notifica o SNS"
  }

  assert {
    condition = alltrue([
      for job, alarm in aws_cloudwatch_metric_alarm.app_redis_down :
      alarm.alarm_name == "birthhub-360-prod-app-redis-down-${job}" &&
      alarm.metric_name == "redis_connection_up" &&
      alarm.namespace == "BirthHub360/App" &&
      alarm.comparison_operator == "LessThanThreshold" &&
      alarm.threshold == 1 &&
      alarm.evaluation_periods == 2 &&
      alarm.period == 300 &&
      alarm.statistic == "Minimum" &&
      alarm.treat_missing_data == "notBreaching" &&
      alarm.dimensions == tomap({ ClusterName = "birthhub360-app", job = job, role = "bullmq" }) &&
      alarm.alarm_actions == toset([aws_sns_topic.alarms.arn]) &&
      alarm.ok_actions == toset([aws_sns_topic.alarms.arn])
    ])
    error_message = "alarmes Redis por job observam redis_connection_up role=bullmq e notificam o SNS"
  }

  assert {
    condition = alltrue([
      for job, alarm in aws_cloudwatch_metric_alarm.app_db_pool_saturated :
      alarm.alarm_name == "birthhub-360-prod-app-db-pool-saturated-${job}" &&
      alarm.metric_name == "pg_pool_waiting_requests" &&
      alarm.namespace == "BirthHub360/App" &&
      alarm.comparison_operator == "GreaterThanThreshold" &&
      alarm.threshold == 0 &&
      alarm.evaluation_periods == 1 &&
      alarm.period == 300 &&
      alarm.statistic == "Maximum" &&
      alarm.treat_missing_data == "notBreaching" &&
      alarm.dimensions == tomap({ ClusterName = "birthhub360-app", job = job }) &&
      alarm.alarm_actions == toset([aws_sns_topic.alarms.arn]) &&
      alarm.ok_actions == toset([aws_sns_topic.alarms.arn])
    ])
    error_message = "alarmes de pool por job observam pg_pool_waiting_requests e notificam o SNS"
  }

  assert {
    condition = (
      aws_budgets_budget.monthly[0].name == "birthhub-360-prod-monthly-cost" &&
      aws_budgets_budget.monthly[0].budget_type == "COST" &&
      toset([
        for n in aws_budgets_budget.monthly[0].notification :
        "${n.threshold}|${n.notification_type}|${n.comparison_operator}|${n.threshold_type}|${join(",", sort(tolist(n.subscriber_email_addresses)))}"
        ]) == toset([
        "10|ACTUAL|GREATER_THAN|PERCENTAGE|alertas@example.com",
        "50|ACTUAL|GREATER_THAN|PERCENTAGE|alertas@example.com",
        "90|ACTUAL|GREATER_THAN|PERCENTAGE|alertas@example.com",
        "90|FORECASTED|GREATER_THAN|PERCENTAGE|alertas@example.com",
      ]) &&
      length(aws_budgets_budget.monthly[0].cost_filter) == 0 &&
      length(aws_budgets_budget.monthly[0].auto_adjust_data) == 0 &&
      length(aws_budgets_budget.monthly[0].planned_limit) == 0
    )
    error_message = "notificações do budget 10/50/90 ACTUAL + 90 FORECASTED só para o e-mail configurado"
  }

  assert {
    condition = (
      aws_sns_topic_subscription.email[0].topic_arn == aws_sns_topic.alarms.arn &&
      aws_sns_topic_subscription.email[0].protocol == "email" &&
      aws_sns_topic_subscription.email[0].endpoint == "alertas@example.com"
    )
    error_message = "assinatura de e-mail ligada ao tópico SNS de alarmes"
  }

  assert {
    condition = (
      aws_subnet.private[0].outpost_arn == null &&
      aws_subnet.private[0].enable_lni_at_device_index == null
    )
    error_message = "subnet privada na AZ da regiao, sem Outpost nem LNI (ausencia explicita, FIX-IAC-AWS-63)"
  }
}
