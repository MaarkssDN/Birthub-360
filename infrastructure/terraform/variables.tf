variable "aws_region" {
  description = "Região AWS da fundação de produção (sa-east-1 = São Paulo)."
  type        = string
  default     = "sa-east-1"
  # Só formato de região AWS (ex.: sa-east-1, us-east-2, ap-southeast-2);
  # NÃO restringe a região — a escolha é decisão DEC-004 (FIX-IAC-AWS-12).
  validation {
    condition     = can(regex("^[a-z]{2}(-[a-z]+){1,2}-[0-9]$", var.aws_region))
    error_message = "aws_region deve ter formato de região AWS (ex.: sa-east-1); a escolha da região é decisão DEC-004, aqui só o formato é validado."
  }
}

variable "environment" {
  description = "Ambiente lógico dos recursos."
  type        = string
  default     = "prod"
  # Entra em local.name (nomes de recursos e caminho SSM
  # '<project>-<environment>/app-metrics/operator-token'): slug curto.
  validation {
    condition     = can(regex("^[a-z][a-z0-9-]{0,19}$", var.environment))
    error_message = "environment deve ser slug minúsculo de até 20 caracteres (entra em nomes de recursos e no caminho SSM)."
  }
}

variable "project_name" {
  description = "Prefixo de nomes de recursos AWS."
  type        = string
  default     = "birthhub-360"
  # Prefixo de nomes AWS (local.name): slug seguro para S3/IAM/SSM.
  validation {
    condition     = can(regex("^[a-z0-9][a-z0-9-]{1,30}[a-z0-9]$", var.project_name))
    error_message = "project_name deve ser slug minúsculo (letras, dígitos e hífens, 3-32 caracteres, sem hífen nas pontas)."
  }
}

variable "instance_type" {
  description = "Tipo da instância EC2 de produção (single-node, ver docs/operations/DEPLOY_EC2.md)."
  type        = string
  default     = "t3.small"
  validation {
    condition     = can(regex("^[a-z][a-z0-9-]*\\.[a-z0-9]+$", var.instance_type))
    error_message = "instance_type deve ter formato familia.tamanho (ex.: t3.small)."
  }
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
  validation {
    condition     = var.key_name == "" || can(regex("^[A-Za-z0-9][A-Za-z0-9._-]{0,254}$", var.key_name))
    error_message = "key_name deve ser vazio (SSM) ou nome de par de chaves EC2 sem espaços."
  }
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
    condition     = var.budget_limit_amount == "" ? true : (can(regex("^[0-9]+(\\.[0-9]+)?$", var.budget_limit_amount)) ? tonumber(var.budget_limit_amount) > 0 : false)
    error_message = "budget_limit_amount deve ser vazio ou um número positivo em USD."
  }
}

# --- PEND-184 / Agente 95: métricas de aplicação (CloudWatch Agent → /metrics) ---

variable "app_metrics_enabled" {
  description = "Liga a coleta de métricas de aplicação no nó EC2 (SSM doc + CloudWatch Agent scrape /metrics do app e do worker, namespace BirthHub360/App) e os alarmes correspondentes. Só ativar quando a aplicação roda com EXPOSE_METRICS=true e PLATFORM_OPERATOR_TOKEN configurado e o SecureString pré-existente '<project>-<environment>/app-metrics/operator-token' já foi criado fora do Terraform pelo operador (o Terraform nunca vê o valor — FIX-IAC-AWS-11) — e, idealmente, com o worker dedicado (ENABLE_QUEUES=true) no mesmo nó, senão o alarme AppWorkerDown dispara falso positivo."
  type        = bool
  default     = false
}

variable "app_metrics_app_port" {
  description = "Porta HTTP do processo app no nó (env.PORT; default da aplicação é 3005). Deve casar com o PORT configurado no deploy."
  type        = string
  default     = "3005"
  validation {
    condition     = can(regex("^[0-9]+$", var.app_metrics_app_port)) ? (tonumber(var.app_metrics_app_port) >= 1 && tonumber(var.app_metrics_app_port) <= 65535) : false
    error_message = "app_metrics_app_port deve ser porta TCP válida (1-65535)."
  }
}

variable "app_metrics_worker_port" {
  description = "Porta do health/metrics server do worker dedicado (WORKER_HEALTH_PORT; default 3006)."
  type        = string
  default     = "3006"
  validation {
    condition     = can(regex("^[0-9]+$", var.app_metrics_worker_port)) ? (tonumber(var.app_metrics_worker_port) >= 1 && tonumber(var.app_metrics_worker_port) <= 65535) : false
    error_message = "app_metrics_worker_port deve ser porta TCP válida (1-65535)."
  }

  # Validation cruzada (referencia outra variável): exige Terraform >= 1.9
  # (required_version subido em backend.tf/versions.tf; CI usa 1.9.8).
  validation {
    condition     = var.app_metrics_worker_port != var.app_metrics_app_port
    error_message = "app_metrics_worker_port deve ser diferente de app_metrics_app_port (app e worker são processos distintos no nó)."
  }
}

variable "app_metrics_scrape_interval_seconds" {
  description = "Intervalo de scrape do CloudWatch Agent para /metrics (segundos). Mínimo prático 60 — CW Agent não recomenda <60 para alta cardinalidade."
  type        = number
  default     = 60
  # Mínimo prático do CW Agent (60s, ver descrição) e teto no período dos
  # alarmes (300s em app-metrics.tf): acima disso o alarme fica sem dado.
  validation {
    condition     = var.app_metrics_scrape_interval_seconds >= 60 && var.app_metrics_scrape_interval_seconds <= 300
    error_message = "app_metrics_scrape_interval_seconds deve ficar entre 60 e 300 (mínimo do CW Agent; teto = período de 300s dos alarmes)."
  }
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

variable "ec2_termination_protection" {
  description = "Proteção contra término acidental da EC2 (disable_api_termination). Opt-in: ligar em produção real; desligar antes de destroy planejado."
  type        = bool
  default     = false
}

variable "ec2_detailed_monitoring" {
  description = "Monitoramento detalhado CloudWatch da EC2 (1 min). Opt-in: gera custo por métrica; só com decisão de orçamento."
  type        = bool
  default     = false
}

variable "s3_kms_enabled" {
  description = "Criptografia SSE-KMS (chave gerenciada aws/s3, bucket key) no bucket de backups. Opt-in: KMS gera custo por requisição; default mantém AES256."
  type        = bool
  default     = false
}

variable "backup_kms_key_arn" {
  description = "ARN de chave KMS para o cofre AWS Backup. Vazio = criptografia padrão do serviço; preencher só com chave/decisão próprias."
  type        = string
  default     = ""

  validation {
    condition     = var.backup_kms_key_arn == "" || can(regex("^arn:aws:kms:[a-z0-9-]+:[0-9]{12}:key/.+", var.backup_kms_key_arn))
    error_message = "backup_kms_key_arn deve ser vazio ou um ARN de chave KMS válido."
  }
}

variable "restrict_egress" {
  description = "Restringe o egress do nó a DNS(53 udp/tcp), HTTP(80), HTTPS(443), NTP(123 udp) e SMTP submission(587). Opt-in: validar integrações (Bitrix/WhatsApp/e-mail/APIs) antes de ligar; default mantém egress total atual."
  type        = bool
  default     = false
}

variable "private_subnet_enabled" {
  description = "Cria subnet privada (10.42.2.0/24, sem rota para IGW e sem IP público) para cargas internas futuras (RDS/cache). Opt-in; NAT Gateway NÃO é criado (custo/decisão de arquitetura à parte)."
  type        = bool
  default     = false
}
