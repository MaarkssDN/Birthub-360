# FIX-IAC-AWS-24 (Terra 91): validations restantes com run próprio.
#
# São 17 blocos validation em variables.tf; a suíte opt_ins já prova 5
# (SSH público, portas iguais, região, budget, scrape). As 12 restantes
# só eram conferidas como texto pelo contract check — aqui cada uma
# rejeita entrada inválida de verdade, com expect_failures nomeando a
# variável. Sem credencial e sem AWS real: mock_provider e
# command = plan. Nada aqui decide região/topologia/orçamento (DEC-004).

mock_provider "aws" {
  mock_data "aws_availability_zones" {
    defaults = {
      names = ["sa-east-1a"]
    }
  }

  mock_data "aws_caller_identity" {
    defaults = {
      account_id = "123456789012"
    }
  }

  mock_data "aws_ami" {
    defaults = {
      id = "ami-0123456789abcdef0"
    }
  }

  mock_data "aws_iam_policy_document" {
    defaults = {
      json = "{\"Version\":\"2012-10-17\",\"Statement\":[]}"
    }
  }

  mock_data "aws_partition" {
    defaults = {
      partition = "aws"
    }
  }

  mock_data "aws_kms_alias" {
    defaults = {
      target_key_arn = "arn:aws:kms:sa-east-1:123456789012:key/00000000-0000-0000-0000-000000000000"
    }
  }
}

run "validation_environment_invalido_rejeitado" {
  command = plan

  variables {
    environment = "Produção"
  }

  expect_failures = [var.environment]
}

run "validation_project_name_invalido_rejeitado" {
  command = plan

  variables {
    project_name = "-birthhub-"
  }

  expect_failures = [var.project_name]
}

run "validation_instance_type_invalido_rejeitado" {
  command = plan

  variables {
    instance_type = "t3small"
  }

  expect_failures = [var.instance_type]
}

run "validation_volume_fora_da_faixa_rejeitado" {
  command = plan

  variables {
    root_volume_size_gb = 10
  }

  expect_failures = [var.root_volume_size_gb]
}

run "validation_key_name_com_espaco_rejeitado" {
  command = plan

  variables {
    key_name = "minha chave"
  }

  expect_failures = [var.key_name]
}

run "validation_backup_retention_fora_da_faixa_rejeitado" {
  command = plan

  variables {
    backup_retention_days = 0
  }

  expect_failures = [var.backup_retention_days]
}

run "validation_s3_retention_fora_da_faixa_rejeitado" {
  command = plan

  variables {
    s3_backup_retention_days = 731
  }

  expect_failures = [var.s3_backup_retention_days]
}

run "validation_alarm_email_invalido_rejeitado" {
  command = plan

  variables {
    alarm_email = "sem-arroba"
  }

  expect_failures = [var.alarm_email]
}

run "validation_app_port_fora_da_faixa_rejeitada" {
  command = plan

  variables {
    app_metrics_app_port = "70000"
  }

  expect_failures = [var.app_metrics_app_port]
}

run "validation_worker_port_nao_numerica_rejeitada" {
  command = plan

  variables {
    app_metrics_worker_port = "abc"
  }

  expect_failures = [var.app_metrics_worker_port]
}

run "validation_flow_logs_retention_invalida_rejeitada" {
  command = plan

  variables {
    vpc_flow_logs_retention_days = 45
  }

  expect_failures = [var.vpc_flow_logs_retention_days]
}

run "validation_backup_kms_arn_invalido_rejeitado" {
  command = plan

  variables {
    backup_kms_key_arn = "arn:aws:s3:::bucket"
  }

  expect_failures = [var.backup_kms_key_arn]
}

# FIX-IAC-AWS-25 (Terra 91): valores-limite válidos das validations.
#
# A FIX-IAC-AWS-24 provou a rejeição; faltava provar que as fronteiras
# válidas não são rejeitadas por engano (off-by-one em faixa/regex). Os
# 4 runs abaixo agrupam os limites inferiores, superiores e formatos
# válidos das 17 validations, com assertiva no recurso quando o valor
# chega a ele. Valores são sintéticos de teste: região/e-mail/orçamento
# aqui não decidem nada da DEC-004.

run "limites_inferiores_validos_aceitos" {
  command = plan

  variables {
    environment                         = "a"
    project_name                        = "a-b"
    instance_type                       = "a.b"
    root_volume_size_gb                 = 20
    key_name                            = "a"
    allowed_ssh_cidr                    = "203.0.113.10/32"
    backup_retention_days               = 1
    s3_backup_retention_days            = 1
    alarm_email                         = "a@b.c"
    budget_limit_amount                 = "0.01"
    app_metrics_app_port                = "1"
    app_metrics_worker_port             = "2"
    app_metrics_scrape_interval_seconds = 60
    vpc_flow_logs_enabled               = true
    vpc_flow_logs_retention_days        = 1
    backup_kms_key_arn                  = "arn:aws:kms:sa-east-1:123456789012:key/00000000-0000-0000-0000-000000000000"
  }

  assert {
    condition     = one(aws_instance.app.root_block_device).volume_size == 20 && aws_instance.app.instance_type == "a.b" && aws_instance.app.key_name == "a"
    error_message = "limites inferiores de volume/instance_type/key_name aceitos e refletidos na EC2"
  }

  assert {
    condition = (
      one(one(aws_backup_plan.daily.rule).lifecycle).delete_after == 1 &&
      one(one(aws_s3_bucket_lifecycle_configuration.backups.rule).expiration).days == 1 &&
      aws_cloudwatch_log_group.vpc_flow_logs[0].retention_in_days == 1
    )
    error_message = "retenções mínimas (backup/S3/Flow Logs = 1) aceitas e refletidas"
  }

  assert {
    condition     = aws_budgets_budget.monthly[0].limit_amount == "0.01"
    error_message = "budget positivo mínimo aceito com e-mail válido"
  }
}

run "limites_superiores_validos_aceitos" {
  command = plan

  variables {
    project_name                        = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
    root_volume_size_gb                 = 500
    backup_retention_days               = 365
    s3_backup_retention_days            = 730
    app_metrics_app_port                = "65534"
    app_metrics_worker_port             = "65535"
    app_metrics_scrape_interval_seconds = 300
    vpc_flow_logs_enabled               = true
    vpc_flow_logs_retention_days        = 3653
  }

  assert {
    condition     = one(aws_instance.app.root_block_device).volume_size == 500
    error_message = "volume máximo de 500 GB aceito"
  }

  assert {
    condition = (
      one(one(aws_backup_plan.daily.rule).lifecycle).delete_after == 365 &&
      one(one(aws_s3_bucket_lifecycle_configuration.backups.rule).expiration).days == 730 &&
      aws_cloudwatch_log_group.vpc_flow_logs[0].retention_in_days == 3653
    )
    error_message = "retenções máximas (backup 365/S3 730/Flow Logs 3653) aceitas e refletidas"
  }
}

run "environment_e_key_name_no_tamanho_maximo_aceitos" {
  command = plan

  variables {
    environment = "aaaaaaaaaaaaaaaaaaaa"
    key_name    = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
  }

  assert {
    condition     = length(aws_instance.app.key_name) == 255
    error_message = "key_name com 255 caracteres aceito"
  }

  assert {
    condition     = endswith(aws_vpc.main.tags.Name, "-aaaaaaaaaaaaaaaaaaaa-vpc")
    error_message = "environment com 20 caracteres aceito e refletido nos nomes"
  }
}

run "formatos_validos_aceitos_sem_decidir_dec004" {
  command = plan

  variables {
    aws_region          = "ap-southeast-2"
    instance_type       = "m6i.2xlarge"
    allowed_ssh_cidr    = "198.51.100.0/24"
    alarm_email         = "alertas+teste@example.com"
    budget_limit_amount = "10.50"
    backup_kms_key_arn  = "arn:aws:kms:ap-southeast-2:123456789012:key/00000000-0000-0000-0000-000000000000"
  }

  assert {
    condition     = aws_budgets_budget.monthly[0].limit_amount == "10.50" && aws_instance.app.instance_type == "m6i.2xlarge"
    error_message = "formatos válidos de budget/instance_type aceitos"
  }

  assert {
    condition     = length([for rule in aws_security_group.app.ingress : rule if rule.from_port == 22 && contains(rule.cidr_blocks, "198.51.100.0/24")]) == 1
    error_message = "CIDR SSH restrito válido vira regra 22 única"
  }
}
