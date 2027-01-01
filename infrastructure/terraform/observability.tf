# PEND-184 (rascunho): observabilidade mínima de produção — hoje é ZERO
# (infrastructure/observability/** é stack LOCAL via docker-compose).
# Aqui: SNS + alarmes CloudWatch nativos da EC2. Métricas de aplicação
# (/metrics do app, filas, sync) continuam sendo escopo do Agente 95 —
# ver handoff no relatório .agents/runs/20261201-agente91-pend184.md.

resource "aws_sns_topic" "alarms" {
  name              = "${local.name}-alarms"
  kms_master_key_id = "alias/aws/sns"
  # FIX-IAC-AWS-42: explícitos os defaults do provider — tópico
  # standard (não FIFO) e sem deduplicação por conteúdo; virar FIFO
  # mudaria nome/ordenação e quebraria as assinaturas de e-mail.
  fifo_topic                  = false
  content_based_deduplication = false
  # FIX-IAC-AWS-49: default explicito — assinatura das notificacoes na
  # versao 1 (SHA1); trocar para a 2 (SHA256) muda a verificacao de quem
  # recebe e e decisao operacional separada.
  signature_version = 1
  # FIX-IAC-AWS-50: default explicito — tracing X-Ray em PassThrough
  # (sem amostragem ativa); mudar para Active e decisao separada.
  tracing_config = "PassThrough"
  # FIX-IAC-AWS-58: defaults explicitos — sem delivery status logging
  # amostrado em nenhum protocolo (taxa 0; ligar exige role de feedback
  # e gera log/custo); ativar qualquer um e decisao operacional separada.
  application_success_feedback_sample_rate = 0
  firehose_success_feedback_sample_rate    = 0
  http_success_feedback_sample_rate        = 0
  lambda_success_feedback_sample_rate      = 0
  sqs_success_feedback_sample_rate         = 0
  # FIX-IAC-AWS-59: ausencia explicita — sem delivery_policy (retry de
  # entrega padrao do SNS), sem archive_policy (so FIFO) e sem
  # display_name proprio (assunto do e-mail segue o nome do topico);
  # ausencia travada em teste.
  # FIX-IAC-AWS-62: ausencia explicita — sem role de feedback de
  # sucesso/falha em nenhum protocolo (application/firehose/http/
  # lambda/sqs): sem delivery status logging, nenhuma role grava log
  # de entrega; ausencia travada em teste.
}

resource "aws_sns_topic_subscription" "email" {
  count     = var.alarm_email != "" ? 1 : 0
  topic_arn = aws_sns_topic.alarms.arn
  protocol  = "email"
  endpoint  = var.alarm_email
  # FIX-IAC-AWS-47: defaults explicitos da assinatura — entrega com o
  # envelope SNS padrao (sem raw), confirmacao manual pelo e-mail (sem
  # auto-confirm) e timeout de confirmacao de 1min do provider. Mudar
  # qualquer um e decisao operacional separada.
  raw_message_delivery            = false
  endpoint_auto_confirms          = false
  confirmation_timeout_in_minutes = 1
  # FIX-IAC-AWS-52: default explicito — filtro (se um dia houver) sobre
  # atributos da mensagem, nao sobre o corpo; trocar o escopo mudaria
  # quais alarmes chegam ao e-mail sem teste reprovar.
  filter_policy_scope = "MessageAttributes"
  # FIX-IAC-AWS-59: ausencia explicita — sem filter_policy (nenhum
  # alarme e filtrado antes do e-mail), sem redrive_policy (sem DLQ
  # escondendo falha de entrega) e sem delivery_policy proprio;
  # ausencia travada em teste.
  # FIX-IAC-AWS-62: ausencia explicita — sem replay_policy (sem
  # replay de arquivo de mensagens, recurso de topico FIFO/arquivo);
  # ausencia travada em teste.
}

resource "aws_cloudwatch_metric_alarm" "instance_status" {
  alarm_name          = "${local.name}-instance-status-check"
  comparison_operator = "GreaterThanThreshold"
  evaluation_periods  = 2
  metric_name         = "StatusCheckFailed"
  namespace           = "AWS/EC2"
  period              = 300
  statistic           = "Maximum"
  threshold           = 0
  # FIX-IAC-AWS-38: explícito o default do provider — métrica ausente
  # (instância parada/terminada) não dispara nem recupera; mudar para
  # "breaching" é decisão operacional separada, não feita aqui.
  treat_missing_data = "missing"
  # FIX-IAC-AWS-42: explícitos os defaults — ações ligadas e
  # datapoints_to_alarm igual a evaluation_periods (todos os períodos
  # precisam violar para disparar); desligar ações calaria o alarme
  # mesmo com assinatura ativa.
  actions_enabled     = true
  datapoints_to_alarm = 2
  # FIX-IAC-AWS-51: default explicito — sem acao no estado
  # INSUFFICIENT_DATA (so disparo/recuperacao notificam o SNS).
  insufficient_data_actions = []
  # FIX-IAC-AWS-56: default explicito — percentil com poucas amostras
  # e avaliado (nao ignorado); "ignore" mudaria a avaliacao do alarme
  # se a estatistica um dia virar percentil, sem teste reprovar.
  evaluate_low_sample_count_percentiles = "evaluate"
  # FIX-IAC-AWS-59: ausencia explicita — alarme de metrica simples, sem
  # unit/extended_statistic/threshold_metric_id (percentil, unidade ou
  # limiar por metrica mudariam a avaliacao); idem cpu_high e alarmes de
  # aplicacao. Ausencia travada em teste.
  # FIX-IAC-AWS-63: ausencia explicita — sem metric_query: alarme da
  # metrica nomeada acima, sem expressao matematica/composicao com
  # outras metricas mudando a avaliacao; idem cpu_high e alarmes de
  # aplicacao. Ausencia travada em teste.
  alarm_description = "Falha de status check da instancia EC2 de producao."
  dimensions        = { InstanceId = aws_instance.app.id }
  alarm_actions     = [aws_sns_topic.alarms.arn]
  ok_actions        = [aws_sns_topic.alarms.arn]
}

resource "aws_cloudwatch_metric_alarm" "cpu_high" {
  alarm_name                            = "${local.name}-cpu-high"
  comparison_operator                   = "GreaterThanThreshold"
  evaluation_periods                    = 3
  metric_name                           = "CPUUtilization"
  namespace                             = "AWS/EC2"
  period                                = 300
  statistic                             = "Average"
  threshold                             = 80
  treat_missing_data                    = "missing"  # idem alarme de status (FIX-IAC-AWS-38)
  actions_enabled                       = true       # idem FIX-IAC-AWS-42
  datapoints_to_alarm                   = 3          # = evaluation_periods (FIX-IAC-AWS-42)
  insufficient_data_actions             = []         # idem FIX-IAC-AWS-51
  evaluate_low_sample_count_percentiles = "evaluate" # idem FIX-IAC-AWS-56
  alarm_description                     = "CPU > 80% por 15min na EC2 de producao."
  dimensions                            = { InstanceId = aws_instance.app.id }
  alarm_actions                         = [aws_sns_topic.alarms.arn]
  ok_actions                            = [aws_sns_topic.alarms.arn]
}
