# PEND-184 (rascunho): backup agendado do nó de produção.
# Cobre EC2 + volumes EBS (raiz e dados) — onde vivem Postgres/Redis/Qdrant/
# MinIO do docker-compose de produção. NÃO substitui dump lógico do banco:
# agendamento de `pg_dump`/export Qdrant/MinIO é handoff para o Agente 19
# (scripts/backup/**) e deve gravar neste bucket ou em prefixo dedicado.

resource "aws_backup_vault" "main" {
  name = "${local.name}-backup-vault"
}

resource "aws_backup_plan" "daily" {
  name = "${local.name}-daily"

  rule {
    rule_name         = "daily-ec2"
    target_vault_name = aws_backup_vault.main.name
    schedule          = "cron(0 5 * * ? *)" # 05:00 UTC = 02:00 America/Sao_Paulo
    start_window      = 60
    completion_window = 180

    lifecycle {
      delete_after = var.backup_retention_days
    }
  }
}

# Role do serviço AWS Backup (mesma account, escopo do serviço).
resource "aws_iam_role" "backup" {
  name = "${local.name}-backup-role"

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
}
