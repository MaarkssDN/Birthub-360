# Bootstrap do backend Terraform (bucket de state + tabela de lock).
#
# Módulo SEPARADO, com state LOCAL, aplicado uma única vez ANTES do módulo
# principal (../backend.tf aponta para estes recursos). Auditoria IaC
# 15/12/2026: o bootstrap era manual e não codificado, sem prevent_destroy.
#
# NÃO aplicar sem decisão de Marcelo (região/topologia/orçamento — DEC-004
# pendente; conta real us-east-2 gratuita/manual × este rascunho sa-east-1).
# Se bucket/tabela já existirem criados à mão, importar antes de qualquer
# apply: terraform import aws_s3_bucket.state birthhub360-terraform-state
#         terraform import aws_dynamodb_table.locks birthhub360-terraform-locks

terraform {
  # >= 1.9: alinhado ao módulo principal (../backend.tf); mock_provider dos
  # testes nativos exige >= 1.7 e o CI fixa 1.9.8. Quem roda o bootstrap
  # manualmente precisa de Terraform >= 1.9.
  required_version = ">= 1.9.0"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.0"
    }
  }
  # Sem backend remoto aqui de propósito: este módulo CRIA o backend.
}

variable "aws_region" {
  description = "Região do bucket de state e da tabela de lock (deve casar com ../backend.tf)."
  type        = string
  default     = "sa-east-1"
  # FIX-IAC-AWS-37: mesmo formato validado no módulo principal
  # (FIX-IAC-AWS-12); aqui a região malformada só falharia no provider.
  # NÃO restringe a região — a escolha é decisão DEC-004.
  validation {
    condition     = can(regex("^[a-z]{2}(-[a-z]+){1,2}-[0-9]$", var.aws_region))
    error_message = "aws_region deve ter formato de região AWS (ex.: sa-east-1); a escolha da região é decisão DEC-004, aqui só o formato é validado."
  }
}

# FIX-IAC-AWS-66: idem modulo principal — sem credencial em codigo,
# assume_role/endpoints/alias nem skip_*; ausencia travada no contract.
provider "aws" {
  region = var.aws_region
}

resource "aws_s3_bucket" "state" {
  # FIX-IAC-AWS-60: ausencias explicitas — sem blocos inline legados
  # (cors_rule/grant/lifecycle_rule/logging/object_lock_configuration/
  # replication_configuration/website); state nao e copiado, publicado
  # nem acessado por grant. Ausencia travada por assertiva no teste.
  bucket        = "birthhub360-terraform-state"
  force_destroy = false
  # FIX-IAC-AWS-49: default explicito — sem Object Lock no bucket de
  # state (idem bucket de backups; ligar e decisao operacional separada).
  object_lock_enabled = false

  lifecycle {
    prevent_destroy = true
  }

  tags = { Name = "birthhub360-terraform-state", Purpose = "terraform-state" }
}

resource "aws_s3_bucket_versioning" "state" {
  bucket = aws_s3_bucket.state.id

  versioning_configuration {
    status = "Enabled"
    # FIX-IAC-AWS-44: default explicito — MFA delete desligado (ligar
    # exige root/MFA e e decisao operacional separada).
    mfa_delete = "Disabled"
  }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "state" {
  bucket = aws_s3_bucket.state.id

  rule {
    # FIX-IAC-AWS-50: default explicito — sem S3 Bucket Key (so faz
    # sentido com SSE-KMS; aqui o state usa AES256).
    bucket_key_enabled = false

    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}

resource "aws_s3_bucket_public_access_block" "state" {
  bucket = aws_s3_bucket.state.id

  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_dynamodb_table" "locks" {
  # FIX-IAC-AWS-60: ausencias explicitas — sem range_key, restore,
  # indices secundarios, replica, import_table nem on_demand_throughput;
  # lock e item unico por LockID, sem copia nem teto. Assertiva no teste.
  name         = "birthhub360-terraform-locks"
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "LockID"
  # FIX-IAC-AWS-48: defaults explicitos da tabela de locks — classe
  # STANDARD (STANDARD_IA e custo/comportamento separados), sem stream
  # (ligar geraria eventos/custo) e sem deletion protection do DynamoDB
  # (a protecao vigente e o prevent_destroy abaixo; ligar a do servico
  # exigiria desliga-la antes de qualquer destroy/import futuro).
  table_class                 = "STANDARD"
  stream_enabled              = false
  deletion_protection_enabled = false

  attribute {
    name = "LockID"
    type = "S"
  }

  point_in_time_recovery {
    enabled = true
    # FIX-IAC-AWS-48: default explicito — janela PITR de 35 dias (maximo
    # do servico); encurtar reduziria a janela de restore dos locks.
    recovery_period_in_days = 35
  }

  server_side_encryption {
    enabled = true
  }

  # FIX-IAC-AWS-54: default explicito — TTL desligado (item de lock
  # nunca expira sozinho); ligar TTL apagaria locks por idade.
  ttl {
    attribute_name = "ttl"
    enabled        = false
  }

  lifecycle {
    prevent_destroy = true
  }

  tags = { Name = "birthhub360-terraform-locks", Purpose = "terraform-state-lock" }
}

# Identificadores operacionais, sem segredo: `sensitive = false` explícito.
# Conferir contra bucket/dynamodb_table de ../backend.tf antes de inicializar
# o módulo principal (runbook em README.md, FIX-IAC-AWS-18).
output "state_bucket" {
  description = "Nome do bucket S3 do state remoto. Precisa ser igual ao bucket de ../backend.tf (birthhub360-terraform-state)."
  value       = aws_s3_bucket.state.bucket
  sensitive   = false
}

output "lock_table" {
  description = "Nome da tabela DynamoDB de locks do state. Precisa ser igual ao dynamodb_table de ../backend.tf (birthhub360-terraform-locks)."
  value       = aws_dynamodb_table.locks.name
  sensitive   = false
}
