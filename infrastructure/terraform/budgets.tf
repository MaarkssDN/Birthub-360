# FIX-IAC-AWS (Terra 91): orçamento mensal codificado com alertas 10/50/90%.
#
# Verdade de estado (DEC-004): a conta atual é us-east-2, plano gratuito/
# créditos, com orçamento e alertas criados MANUALMENTE e e-mail de
# verificação pendente de confirmação de Marcelo. Este recurso NÃO importa,
# não substitui e não confirma aquele orçamento: ele só é criado quando
# budget_limit_amount E alarm_email forem definidos explicitamente (tfvars
# local, nunca commitado), em um apply futuro autorizado. Sem os dois, o
# count é 0 e nada muda na conta.

locals {
  budget_enabled = var.budget_limit_amount != "" && var.alarm_email != ""
}

resource "aws_budgets_budget" "monthly" {
  count = local.budget_enabled ? 1 : 0

  name         = "${local.name}-monthly-cost"
  budget_type  = "COST"
  limit_amount = var.budget_limit_amount
  limit_unit   = "USD"
  time_unit    = "MONTHLY"

  # FIX-IAC-AWS-47: defaults explicitos da base de custo — todos os
  # componentes incluidos (credito/desconto/reembolso/imposto/suporte/
  # upfront/recorrente/assinaturas), sem custo amortizado nem blended.
  # Excluir qualquer componente ou trocar a base mudaria o valor que
  # dispara os alertas 10/50/90% sem teste reprovar; mudar e decisao
  # operacional separada (DEC-004 intocada: segue opt-in duplo).
  # FIX-IAC-AWS-58: ausencia explicita — sem cost_filter (orcamento
  # sobre a conta toda; filtro por servico/tag esconderia gasto dos
  # alertas), sem auto_adjust_data e sem planned_limit; bloco ausente
  # nao e declaravel como = [] neste provider, ausencia travada em
  # teste (DEC-004 intocada: segue opt-in duplo).
  # FIX-IAC-AWS-62: ausencia explicita — sem time_period_end
  # (orcamento mensal recorrente sem data de fim; um fim faria os
  # alertas pararem sozinhos); ausencia travada em teste.

  cost_types {
    include_credit             = true
    include_discount           = true
    include_other_subscription = true
    include_recurring          = true
    include_refund             = true
    include_subscription       = true
    include_support            = true
    include_tax                = true
    include_upfront            = true
    use_amortized              = false
    use_blended                = false
  }

  notification {
    comparison_operator        = "GREATER_THAN"
    threshold                  = 10
    threshold_type             = "PERCENTAGE"
    notification_type          = "ACTUAL"
    subscriber_email_addresses = [var.alarm_email]
    # FIX-IAC-AWS-53: default explicito — alerta so por e-mail, sem topico SNS.
    subscriber_sns_topic_arns = []
  }

  notification {
    comparison_operator        = "GREATER_THAN"
    threshold                  = 50
    threshold_type             = "PERCENTAGE"
    notification_type          = "ACTUAL"
    subscriber_email_addresses = [var.alarm_email]
    # FIX-IAC-AWS-53: default explicito — alerta so por e-mail, sem topico SNS.
    subscriber_sns_topic_arns = []
  }

  notification {
    comparison_operator        = "GREATER_THAN"
    threshold                  = 90
    threshold_type             = "PERCENTAGE"
    notification_type          = "ACTUAL"
    subscriber_email_addresses = [var.alarm_email]
    # FIX-IAC-AWS-53: default explicito — alerta so por e-mail, sem topico SNS.
    subscriber_sns_topic_arns = []
  }

  notification {
    comparison_operator        = "GREATER_THAN"
    threshold                  = 90
    threshold_type             = "PERCENTAGE"
    notification_type          = "FORECASTED"
    subscriber_email_addresses = [var.alarm_email]
    # FIX-IAC-AWS-53: default explicito — alerta so por e-mail, sem topico SNS.
    subscriber_sns_topic_arns = []
  }
}
