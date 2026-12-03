output "app_eip" {
  description = "IP público estável da EC2. Após o apply, atualizar BIRTHHUB_EC2_HOST nos scripts de deploy."
  value       = aws_eip.app.public_ip
}

output "app_instance_id" {
  description = "Instance ID da EC2 de produção."
  value       = aws_instance.app.id
}

output "backups_bucket" {
  description = "Bucket S3 de backups off-box."
  value       = aws_s3_bucket.backups.bucket
}

output "backup_vault_name" {
  description = "AWS Backup vault com o plano diário EC2/EBS."
  value       = aws_backup_vault.main.name
}

output "alarms_sns_topic_arn" {
  description = "Tópico SNS dos alarmes CloudWatch."
  value       = aws_sns_topic.alarms.arn
}
