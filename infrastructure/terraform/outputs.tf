# Outputs do módulo principal. Nenhum carrega segredo: são identificadores
# operacionais (IP público, IDs, nomes e ARN), por isso `sensitive = false`
# explícito em todos — quem opera precisa lê-los após um apply futuro.
# Isso não torna o state público: state continua protegido (bucket privado
# do bootstrap) e nenhum output deve passar a expor credencial/token.
# Só existem após apply futuro, que depende da DEC-004 de Marcelo.

output "app_eip" {
  description = "IP público estável (EIP) associado à EC2 single-node. Após apply futuro, atualizar BIRTHHUB_EC2_HOST nos scripts de deploy."
  value       = aws_eip.app.public_ip
  sensitive   = false
}

output "app_instance_id" {
  description = "Instance ID da EC2 single-node (nó único, sem HA). Uso: conferência no console/SSM e seleção do AWS Backup."
  value       = aws_instance.app.id
  sensitive   = false
}

output "backups_bucket" {
  description = "Nome do bucket S3 de backups off-box (o nome embute o account ID por unicidade global). Destino esperado dos dumps lógicos; não é segredo, mas o bucket é privado."
  value       = aws_s3_bucket.backups.bucket
  sensitive   = false
}

output "backup_vault_name" {
  description = "Nome do cofre AWS Backup do plano diário EC2/EBS (cron 05:00 UTC). Retenção em var.backup_retention_days."
  value       = aws_backup_vault.main.name
  sensitive   = false
}

output "alarms_sns_topic_arn" {
  description = "ARN do tópico SNS dos alarmes CloudWatch (o ARN embute o account ID). Assinatura de e-mail só existe com var.alarm_email definido e confirmado por humano."
  value       = aws_sns_topic.alarms.arn
  sensitive   = false
}
