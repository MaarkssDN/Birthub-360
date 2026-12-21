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

  notification {
    comparison_operator        = "GREATER_THAN"
    threshold                  = 10
    threshold_type             = "PERCENTAGE"
    notification_type          = "ACTUAL"
    subscriber_email_addresses = [var.alarm_email]
  }

  notification {
    comparison_operator        = "GREATER_THAN"
    threshold                  = 50
    threshold_type             = "PERCENTAGE"
    notification_type          = "ACTUAL"
    subscriber_email_addresses = [var.alarm_email]
  }

  notification {
    comparison_operator        = "GREATER_THAN"
    threshold                  = 90
    threshold_type             = "PERCENTAGE"
    notification_type          = "ACTUAL"
    subscriber_email_addresses = [var.alarm_email]
  }

  notification {
    comparison_operator        = "GREATER_THAN"
    threshold                  = 90
    threshold_type             = "PERCENTAGE"
    notification_type          = "FORECASTED"
    subscriber_email_addresses = [var.alarm_email]
  }
}
