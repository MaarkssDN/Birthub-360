# PEND-184 (rascunho): bucket S3 para backups off-box (dumps, snapshots de
# volumes, artefatos de restore). Versioning + criptografia + bloqueio total
# de acesso público + ciclo de vida. O bucket de STATE do backend.tf
# (birthhub360-terraform-state) é bootstrap manual — ver README.md.

resource "aws_s3_bucket" "backups" {
  bucket = "${local.name}-backups-${data.aws_caller_identity.current.account_id}"
  # FIX-IAC-AWS-38: explícito como no bucket de state e no cofre —
  # destroy nunca apaga os backups junto (era o default implícito).
  force_destroy = false
  # FIX-IAC-AWS-49: default explicito — sem Object Lock (ligar so na
  # criacao do bucket e muda retencao/apagamento; decisao separada).
  object_lock_enabled = false
  # FIX-IAC-AWS-61: ausencia explicita — sem blocos inline legados
  # (cors/grant/lifecycle/logging/object lock/replicacao/criptografia/
  # versioning/website): versioning/criptografia/lifecycle vivem nos
  # sub-recursos abaixo e nada copia/publica os backups para outro
  # bucket/regiao; bloco ausente nao e declaravel neste provider,
  # ausencia travada em teste (padrao FIX-IAC-AWS-60 no bucket de state).

  tags = { Name = "${local.name}-backups" }
}

resource "aws_s3_bucket_versioning" "backups" {
  bucket = aws_s3_bucket.backups.id

  versioning_configuration {
    status = "Enabled"
    # FIX-IAC-AWS-44: default explicito — MFA delete desligado (ligar
    # exige root/MFA e e decisao operacional separada).
    mfa_delete = "Disabled"
  }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "backups" {
  bucket = aws_s3_bucket.backups.id

  rule {
    bucket_key_enabled = var.s3_kms_enabled

    apply_server_side_encryption_by_default {
      sse_algorithm     = var.s3_kms_enabled ? "aws:kms" : "AES256"
      kms_master_key_id = var.s3_kms_enabled ? "alias/aws/s3" : null
    }
  }
}

resource "aws_s3_bucket_public_access_block" "backups" {
  bucket = aws_s3_bucket.backups.id

  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_lifecycle_configuration" "backups" {
  bucket = aws_s3_bucket.backups.id
  # FIX-IAC-AWS-51: default explicito — objetos abaixo de 128K nao
  # transicionam de classe (padrao atual do S3); varies_by_storage_class
  # mudaria custo/comportamento e e decisao operacional separada.
  transition_default_minimum_object_size = "all_storage_classes_128K"

  rule {
    id     = "expire-old-backups"
    status = "Enabled"

    filter {}

    expiration {
      days = var.s3_backup_retention_days
      # FIX-IAC-AWS-50: default explicito — delete marker de objeto
      # expirado nao e removido por esta regra (so expira versoes).
      expired_object_delete_marker = false
    }

    noncurrent_version_expiration {
      noncurrent_days = 30
    }

    abort_incomplete_multipart_upload {
      days_after_initiation = 7
    }

    # FIX-IAC-AWS-58: ausencia explicita — sem transition/
    # noncurrent_version_transition: versoes ficam em STANDARD ate
    # expirar (IA/Glacier muda custo/recuperacao); bloco ausente nao e
    # declaravel como = [] neste provider, ausencia travada em teste.
  }
}
