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

# --- PEND-184 / Agente 95: métricas de aplicação (CloudWatch Agent → /metrics) ---

variable "app_metrics_enabled" {
  description = "Liga a coleta de métricas de aplicação no nó EC2 (SSM doc + CloudWatch Agent scrape /metrics do app e do worker, namespace BirthHub360/App) e os alarmes correspondentes. Só ativar quando a aplicação roda com EXPOSE_METRICS=true e PLATFORM_OPERATOR_TOKEN configurado — e, idealmente, com o worker dedicado (ENABLE_QUEUES=true) no mesmo nó, senão o alarme AppWorkerDown dispara falso positivo."
  type        = bool
  default     = false
}

variable "app_metrics_operator_token" {
  description = "Token de operador de plataforma (PLATFORM_OPERATOR_TOKEN da aplicação) usado pelo CloudWatch Agent no scrape de /metrics. Armazenado em SSM SecureString — nunca em user_data. Vazio desativa todo o módulo de métricas de app. Fornecer via tfvars/variável de ambiente, nunca commitar valor real."
  type        = string
  sensitive   = true
  default     = ""
}

variable "app_metrics_app_port" {
  description = "Porta HTTP do processo app no nó (env.PORT; default da aplicação é 3005). Deve casar com o PORT configurado no deploy."
  type        = string
  default     = "3005"
}

variable "app_metrics_worker_port" {
  description = "Porta do health/metrics server do worker dedicado (WORKER_HEALTH_PORT; default 3006)."
  type        = string
  default     = "3006"
}

variable "app_metrics_scrape_interval_seconds" {
  description = "Intervalo de scrape do CloudWatch Agent para /metrics (segundos). Mínimo prático 60 — CW Agent não recomenda <60 para alta cardinalidade."
  type        = number
  default     = 60
}
