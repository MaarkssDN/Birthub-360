# Testes nativos do bootstrap do backend (FIX-IAC-AWS-14).
# mock_provider: plano sem credencial e sem AWS real — nada é criado.
# prevent_destroy não é assertável em plano (é meta-argumento de lifecycle,
# fora do estado planejado); a cobertura dele segue no contract check de
# texto tests/unit/infra/terraformBackendLock.test.ts (2 ocorrências).

mock_provider "aws" {}

run "bucket_de_state_protegido" {
  command = plan

  assert {
    condition     = aws_s3_bucket.state.bucket == "birthhub360-terraform-state"
    error_message = "bucket de state deve manter o nome esperado pelo backend principal"
  }

  assert {
    condition     = aws_s3_bucket.state.force_destroy == false
    error_message = "bucket de state nunca pode ter force_destroy"
  }

  assert {
    condition     = one(aws_s3_bucket_versioning.state.versioning_configuration).status == "Enabled"
    error_message = "versioning do bucket de state deve estar Enabled"
  }

  assert {
    condition     = one(aws_s3_bucket_versioning.state.versioning_configuration).mfa_delete == "Disabled"
    error_message = "MFA delete do bucket de state desligado (default explicito, FIX-IAC-AWS-44)"
  }

  assert {
    condition     = one(one(aws_s3_bucket_server_side_encryption_configuration.state.rule).apply_server_side_encryption_by_default).sse_algorithm == "AES256"
    error_message = "SSE do bucket de state deve ser AES256"
  }

  assert {
    condition = (
      aws_s3_bucket_public_access_block.state.block_public_acls == true &&
      aws_s3_bucket_public_access_block.state.block_public_policy == true &&
      aws_s3_bucket_public_access_block.state.ignore_public_acls == true &&
      aws_s3_bucket_public_access_block.state.restrict_public_buckets == true
    )
    error_message = "public access block do bucket de state deve estar total (4 flags)"
  }
}

run "tabela_de_locks_protegida" {
  command = plan

  assert {
    condition     = aws_dynamodb_table.locks.name == "birthhub360-terraform-locks"
    error_message = "tabela de locks deve manter o nome esperado pelo backend principal"
  }

  assert {
    condition     = aws_dynamodb_table.locks.billing_mode == "PAY_PER_REQUEST"
    error_message = "tabela de locks deve ser PAY_PER_REQUEST (sem custo fixo)"
  }

  assert {
    condition     = aws_dynamodb_table.locks.hash_key == "LockID"
    error_message = "hash key da tabela de locks deve ser LockID (exigência do backend S3)"
  }

  assert {
    condition     = one(aws_dynamodb_table.locks.point_in_time_recovery).enabled == true
    error_message = "PITR da tabela de locks deve estar habilitado"
  }

  assert {
    condition     = one(aws_dynamodb_table.locks.server_side_encryption).enabled == true
    error_message = "criptografia da tabela de locks deve estar habilitada"
  }
}

run "outputs_do_backend" {
  command = plan

  assert {
    condition     = output.state_bucket == "birthhub360-terraform-state"
    error_message = "output state_bucket deve expor o bucket de state"
  }

  assert {
    condition     = output.lock_table == "birthhub360-terraform-locks"
    error_message = "output lock_table deve expor a tabela de locks"
  }
}

# FIX-IAC-AWS-33: definição do atributo da tabela de locks. O run
# tabela_de_locks_protegida confere hash_key = "LockID", mas não a
# definição do atributo: trocar o tipo para "N" ou declarar atributo
# extra passaria despercebido — o backend S3 exige LockID string.
# A fiação dos sub-recursos do bucket (versionamento/SSE/bloqueio
# apontando para aws_s3_bucket.state) não é assertável aqui: o id é
# computado e desconhecido em plano no Terraform 1.9.8
# (override_during só existe em versão posterior) e command = apply
# mock reprova no teardown pelo prevent_destroy dos dois recursos
# (conferido nesta frente: 4 runs passam, o arquivo falha). Ela segue
# no contract de texto, como o prevent_destroy.
run "atributo_da_tabela_de_locks" {
  command = plan

  assert {
    condition = (
      length(aws_dynamodb_table.locks.attribute) == 1 &&
      one(aws_dynamodb_table.locks.attribute).name == "LockID" &&
      one(aws_dynamodb_table.locks.attribute).type == "S"
    )
    error_message = "tabela de locks com único atributo LockID do tipo string (exigência do backend S3)"
  }
}

# FIX-IAC-AWS-37: identidade do bootstrap e formato da região.
# As tags Name/Purpose do bucket e da tabela não tinham assertiva
# (trocar/remover passaria despercebido) e a variável aws_region do
# bootstrap não tinha a validation de formato que o módulo principal
# já tem (FIX-IAC-AWS-12): região malformada só falharia no provider.
run "identidade_do_bootstrap" {
  command = plan

  assert {
    condition = (
      length(aws_s3_bucket.state.tags) == 2 &&
      aws_s3_bucket.state.tags.Name == "birthhub360-terraform-state" &&
      aws_s3_bucket.state.tags.Purpose == "terraform-state"
    )
    error_message = "bucket de state com tags Name/Purpose exatas, sem tag extra"
  }

  assert {
    condition = (
      length(aws_dynamodb_table.locks.tags) == 2 &&
      aws_dynamodb_table.locks.tags.Name == "birthhub360-terraform-locks" &&
      aws_dynamodb_table.locks.tags.Purpose == "terraform-state-lock"
    )
    error_message = "tabela de locks com tags Name/Purpose exatas, sem tag extra"
  }
}

run "validation_regiao_malformada_rejeitada" {
  command = plan

  variables {
    aws_region = "sa_east_1"
  }

  expect_failures = [var.aws_region]
}

# FIX-IAC-AWS-48: defaults explicitos da tabela de locks. Classe
# STANDARD, sem stream, sem deletion protection do DynamoDB (protecao
# vigente e o prevent_destroy) e janela PITR de 35 dias nao eram
# declarados nem assertivados — trocar qualquer um passaria
# despercebido (STANDARD_IA/stream mudam custo/comportamento, janela
# menor reduz restore).
run "defaults_explicitos_tabela_de_locks" {
  command = plan

  assert {
    condition = (
      aws_dynamodb_table.locks.table_class == "STANDARD" &&
      aws_dynamodb_table.locks.stream_enabled == false &&
      aws_dynamodb_table.locks.deletion_protection_enabled == false
    )
    error_message = "tabela de locks com classe STANDARD, sem stream e sem deletion protection (default explicito, FIX-IAC-AWS-48)"
  }

  assert {
    condition     = one(aws_dynamodb_table.locks.point_in_time_recovery).recovery_period_in_days == 35
    error_message = "janela PITR da tabela de locks de 35 dias (default explicito, FIX-IAC-AWS-48)"
  }

  assert {
    condition     = one(aws_dynamodb_table.locks.ttl).enabled == false
    error_message = "tabela de locks com TTL desligado, lock nunca expira sozinho (default explicito, FIX-IAC-AWS-54)"
  }
}

run "defaults_explicitos_bucket_de_state" {
  command = plan

  assert {
    condition     = aws_s3_bucket.state.object_lock_enabled == false
    error_message = "bucket de state sem Object Lock (default explicito, FIX-IAC-AWS-49)"
  }

  assert {
    condition     = one(aws_s3_bucket_server_side_encryption_configuration.state.rule).bucket_key_enabled == false
    error_message = "bucket de state sem S3 Bucket Key, AES256 (default explicito, FIX-IAC-AWS-50)"
  }
}

# FIX-IAC-AWS-60: ausencias explicitas do bootstrap. O bucket de state
# nao declarava nem assertava a ausencia dos blocos inline legados
# (logging/replicacao/website/CORS/grant/lifecycle/object lock) nem a
# tabela de locks a ausencia de range_key, restore, indices secundarios,
# replica, import e teto on-demand — ligar qualquer um (state copiado
# para outro bucket/regiao, lock com chave composta, tabela restaurada
# ou replicada) passaria despercebido. Bloco ausente nao e declarável
# neste provider; ausencia travada por assertiva (padrao FIX-IAC-AWS-58).
run "ausencias_explicitas_bootstrap" {
  command = plan

  assert {
    condition = (
      length(aws_s3_bucket.state.cors_rule) == 0 &&
      length(aws_s3_bucket.state.grant) == 0 &&
      length(aws_s3_bucket.state.lifecycle_rule) == 0 &&
      length(aws_s3_bucket.state.logging) == 0 &&
      length(aws_s3_bucket.state.object_lock_configuration) == 0 &&
      length(aws_s3_bucket.state.replication_configuration) == 0 &&
      length(aws_s3_bucket.state.website) == 0
    )
    error_message = "bucket de state sem CORS/grant/lifecycle/logging/object lock/replicacao/website inline (ausencia explicita, FIX-IAC-AWS-60)"
  }

  assert {
    condition = (
      aws_dynamodb_table.locks.range_key == null &&
      aws_dynamodb_table.locks.restore_date_time == null &&
      aws_dynamodb_table.locks.restore_source_name == null &&
      aws_dynamodb_table.locks.restore_source_table_arn == null &&
      aws_dynamodb_table.locks.restore_to_latest_time == null
    )
    error_message = "tabela de locks sem range_key nem restore (ausencia explicita, FIX-IAC-AWS-60)"
  }

  assert {
    condition = (
      length(aws_dynamodb_table.locks.global_secondary_index) == 0 &&
      length(aws_dynamodb_table.locks.local_secondary_index) == 0 &&
      length(aws_dynamodb_table.locks.replica) == 0 &&
      length(aws_dynamodb_table.locks.import_table) == 0 &&
      length(aws_dynamodb_table.locks.on_demand_throughput) == 0
    )
    error_message = "tabela de locks sem indices secundarios/replica/import/teto on-demand (ausencia explicita, FIX-IAC-AWS-60)"
  }

  assert {
    condition     = aws_s3_bucket_server_side_encryption_configuration.state.expected_bucket_owner == null
    error_message = "criptografia do state sem expected_bucket_owner (ausencia explicita, FIX-IAC-AWS-60)"
  }
}
