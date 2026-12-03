variable "aws_region" {
  description = "Região AWS da fundação de produção (sa-east-1 = São Paulo)."
  type        = string
  default     = "sa-east-1"
}

variable "environment" {
  description = "Ambiente lógico dos recursos."
  type        = string
  default     = "prod"
}

variable "project_name" {
  description = "Prefixo de nomes de recursos AWS."
  type        = string
  default     = "birthhub-360"
}

variable "instance_type" {
  description = "Tipo da instância EC2 de produção (single-node, ver docs/operations/DEPLOY_EC2.md)."
  type        = string
  default     = "t3.small"
}

variable "root_volume_size_gb" {
  description = "Tamanho do volume raiz EBS (gp3, criptografado) da EC2."
  type        = number
  default     = 60
}

variable "key_name" {
  description = "Nome do par de chaves EC2 para SSH direto. Vazio = sem chave (preferir SSM Session Manager — a role já recebe AmazonSSMManagedInstanceCore)."
  type        = string
  default     = ""
}

variable "allowed_ssh_cidr" {
  description = "CIDR único permitido para ingress SSH (22). Vazio = nenhuma regra SSH (acesso via SSM Session Manager)."
  type        = string
  default     = ""
}

variable "domain_name" {
  description = "Domínio público da aplicação (referência em tags/outputs; DNS/ACME fora do escopo deste rascunho)."
  type        = string
  default     = ""
}

variable "backup_retention_days" {
  description = "Dias de retenção dos backups diários AWS Backup (EC2/EBS)."
  type        = number
  default     = 30
}

variable "s3_backup_retention_days" {
  description = "Expiração de objetos no bucket de backups (ciclo de vida S3)."
  type        = number
  default     = 90
}

variable "alarm_email" {
  description = "E-mail para assinatura do tópico SNS de alarmes. Vazio = tópico criado sem assinatura (assinar manualmente depois)."
  type        = string
  default     = ""
}
