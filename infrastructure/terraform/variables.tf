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

  validation {
    condition     = var.root_volume_size_gb >= 20 && var.root_volume_size_gb <= 500
    error_message = "root_volume_size_gb deve ficar entre 20 e 500 GB (evita volume acidental/custo)."
  }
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

  validation {
    condition     = var.allowed_ssh_cidr == "" || (can(cidrhost(var.allowed_ssh_cidr, 0)) && var.allowed_ssh_cidr != "0.0.0.0/0" && var.allowed_ssh_cidr != "::/0")
    error_message = "allowed_ssh_cidr deve ser vazio ou um CIDR válido e restrito; 0.0.0.0/0 e ::/0 são proibidos (SSH público)."
  }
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

  validation {
    condition     = var.backup_retention_days >= 1 && var.backup_retention_days <= 365
    error_message = "backup_retention_days deve ficar entre 1 e 365."
  }
}

variable "s3_backup_retention_days" {
  description = "Expiração de objetos no bucket de backups (ciclo de vida S3)."
  type        = number
  default     = 90

  validation {
    condition     = var.s3_backup_retention_days >= 1 && var.s3_backup_retention_days <= 730
    error_message = "s3_backup_retention_days deve ficar entre 1 e 730."
  }
}

variable "alarm_email" {
  description = "E-mail para assinatura do tópico SNS de alarmes e notificações de orçamento. Vazio = SNS sem assinatura e orçamento não criado (alarmes mudos)."
  type        = string
  default     = ""

  validation {
    condition     = var.alarm_email == "" || can(regex("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$", var.alarm_email))
    error_message = "alarm_email deve ser vazio ou um e-mail válido."
  }
}

variable "budget_limit_amount" {
  description = "Limite mensal do AWS Budgets em USD (ex.: \"10\"). Vazio = orçamento NÃO criado por este IaC; o orçamento manual da DEC-004 (us-east-2) não é importado nem substituído. Definir junto com alarm_email para criar alertas 10/50/90%."
  type        = string
  default     = ""

  validation {
    condition     = var.budget_limit_amount == "" || (can(tonumber(var.budget_limit_amount)) && tonumber(var.budget_limit_amount) > 0)
    error_message = "budget_limit_amount deve ser vazio ou um número positivo em USD."
  }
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

variable "vpc_flow_logs_enabled" {
  description = "Liga VPC Flow Logs (ALL) para CloudWatch Logs. Opt-in: gera custo de ingestão/armazenamento; só ativar com decisão de orçamento (DEC-004 pendente)."
  type        = bool
  default     = false
}

variable "vpc_flow_logs_retention_days" {
  description = "Retenção do log group dos VPC Flow Logs (dias, valores aceitos pelo CloudWatch Logs)."
  type        = number
  default     = 30

  validation {
    condition     = contains([1, 3, 5, 7, 14, 30, 60, 90, 120, 150, 180, 365, 400, 545, 731, 1827, 3653], var.vpc_flow_logs_retention_days)
    error_message = "vpc_flow_logs_retention_days deve ser um valor de retenção aceito pelo CloudWatch Logs."
  }
}
