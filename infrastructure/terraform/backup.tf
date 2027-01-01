# PEND-184 (rascunho): backup agendado do nó de produção.
# Cobre EC2 + volumes EBS (raiz e dados) — onde vivem Postgres/Redis/Qdrant/
# MinIO do docker-compose de produção. NÃO substitui dump lógico do banco:
# agendamento de `pg_dump`/export Qdrant/MinIO é handoff para o Agente 19
# (scripts/backup/**) e deve gravar neste bucket ou em prefixo dedicado.

resource "aws_backup_vault" "main" {
  name          = "${local.name}-backup-vault"
  kms_key_arn   = var.backup_kms_key_arn != "" ? var.backup_kms_key_arn : null
  force_destroy = false
}

resource "aws_backup_plan" "daily" {
  name = "${local.name}-daily"
  # FIX-IAC-AWS-58: ausencia explicita — sem advanced_backup_setting
  # (setting avancado por tipo de recurso, ex.: VSS); bloco ausente nao
  # e declaravel como = [] neste provider, ausencia travada em teste.

  rule {
    rule_name         = "daily-ec2"
    target_vault_name = aws_backup_vault.main.name
    schedule          = "cron(0 5 * * ? *)" # 05:00 UTC = 02:00 America/Sao_Paulo
    start_window      = 60
    completion_window = 180
    # FIX-IAC-AWS-44: defaults explicitos — fuso UTC (o cron acima ja
    # assume UTC; trocar o fuso deslocaria o backup sem teste reprovar)
    # e sem backup continuo (PITR e custo/comportamento separados).
    schedule_expression_timezone = "UTC"
    enable_continuous_backup     = false
    # FIX-IAC-AWS-53: default explicito — sem tags extras nos recovery
    # points (so as tags do recurso/default_tags).
    recovery_point_tags = {}
    # FIX-IAC-AWS-58: ausencia explicita — sem copy_action (copia do
    # recovery point para outro cofre/regiao, custo de transferencia/
    # armazenamento); ausencia travada em teste (idem acima).

    lifecycle {
      delete_after = var.backup_retention_days
      # FIX-IAC-AWS-44: default explicito — sem opt-in de archive tier
      # para recursos suportados (custo/recuperacao separados).
      opt_in_to_archive_for_supported_resources = false
      # FIX-IAC-AWS-62: ausencia explicita — sem cold_storage_after
      # (recovery point nunca vai para cold storage antes de expirar;
      # cold muda custo/recuperacao); ausencia travada em teste.
    }
  }
}

# Role do serviço AWS Backup (mesma account, escopo do serviço).
resource "aws_iam_role" "backup" {
  name = "${local.name}-backup-role"
  # FIX-IAC-AWS-42: mesmos defaults explícitos da role da app.
  max_session_duration  = 3600
  path                  = "/"
  force_detach_policies = false
  # FIX-IAC-AWS-59: ausencia explicita — sem permissions_boundary nem
  # description (idem role da app em compute.tf).
  # FIX-IAC-AWS-63: ausencia explicita — sem inline_policy (idem role
  # da app em compute.tf).

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Action    = "sts:AssumeRole"
      Effect    = "Allow"
      Principal = { Service = "backup.amazonaws.com" }
    }]
  })
}

resource "aws_iam_role_policy_attachment" "backup" {
  role       = aws_iam_role.backup.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSBackupServiceRolePolicyForBackup"
}

resource "aws_iam_role_policy_attachment" "backup_restores" {
  role       = aws_iam_role.backup.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSBackupServiceRolePolicyForRestores"
}

resource "aws_backup_selection" "ec2" {
  name         = "${local.name}-ec2"
  plan_id      = aws_backup_plan.daily.id
  iam_role_arn = aws_iam_role.backup.arn

  resources = [
    "arn:aws:ec2:${var.aws_region}:${data.aws_caller_identity.current.account_id}:instance/${aws_instance.app.id}",
  ]
  # FIX-IAC-AWS-54: default explicito — nenhuma exclusao na selecao
  # (so a EC2 acima entra); excluir recurso do backup e decisao
  # operacional separada.
  not_resources = []
  # FIX-IAC-AWS-58: ausencia explicita — sem condition/selection_tag:
  # selecao so pelos resources acima, nada inclui/exclui recurso alem
  # da EC2 nomeada; ausencia travada em teste (idem plano acima).
}
