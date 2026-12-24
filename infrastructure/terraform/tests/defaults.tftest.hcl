# FIX-IAC-AWS-23 (Terra 91): defaults do módulo principal com mock.
#
# A suíte opt_ins prova o que NÃO existe por default e o que cada opt-in
# cria; os recursos sempre presentes (VPC, subnet pública, SG default, EIP,
# IAM da instância, alarmes, SNS, bucket de backups e plano de backup) não
# tinham assertiva alguma. Sem credencial e sem AWS real: mock_provider,
# command = plan nos runs de defaults e command = apply mock só nos runs
# de fiação de alarmes (FIX-IAC-AWS-30), de recursos (FIX-IAC-AWS-29), de
# storage/backup (FIX-IAC-AWS-31) e de outputs (FIX-IAC-AWS-26),
# onde os IDs computados precisam ser conhecidos. Nada decide DEC-004.

mock_provider "aws" {
  mock_data "aws_availability_zones" {
    defaults = {
      # Duas AZs para provar que a subnet pública usa a primeira
      # (FIX-IAC-AWS-35), não qualquer uma da lista.
      names = ["sa-east-1a", "sa-east-1b"]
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

  mock_resource "aws_eip" {
    defaults = {
      id        = "eipalloc-0123456789abcdef0"
      public_ip = "203.0.113.10"
    }
  }

  # IDs fixos para a fiação entre recursos sempre presentes
  # (FIX-IAC-AWS-29): sem eles, trocar o alvo de uma associação/seleção
  # passaria despercebido porque o mock geraria IDs opacos por recurso.
  mock_resource "aws_vpc" {
    defaults = { id = "vpc-0123456789abcdef0" }
  }

  mock_resource "aws_internet_gateway" {
    defaults = { id = "igw-0123456789abcdef0" }
  }

  mock_resource "aws_subnet" {
    defaults = { id = "subnet-0123456789abcdef0" }
  }

  mock_resource "aws_route_table" {
    defaults = { id = "rtb-0123456789abcdef0" }
  }

  mock_resource "aws_security_group" {
    defaults = { id = "sg-0123456789abcdef0" }
  }

  mock_resource "aws_backup_plan" {
    defaults = { id = "01234567-89ab-cdef-0123-456789abcdef" }
  }

  mock_resource "aws_instance" {
    defaults = {
      id  = "i-0123456789abcdef0"
      arn = "arn:aws:ec2:sa-east-1:123456789012:instance/i-0123456789abcdef0"
    }
  }

  mock_resource "aws_iam_role" {
    defaults = {
      arn = "arn:aws:iam::123456789012:role/birthhub-360-prod-mock"
    }
  }

  mock_resource "aws_sns_topic" {
    defaults = {
      arn = "arn:aws:sns:sa-east-1:123456789012:birthhub-360-prod-alarms"
    }
  }

  mock_data "aws_kms_alias" {
    defaults = {
      target_key_arn = "arn:aws:kms:sa-east-1:123456789012:key/00000000-0000-0000-0000-000000000000"
    }
  }
}

run "defaults_rede" {
  command = plan

  assert {
    condition     = aws_vpc.main.cidr_block == "10.42.0.0/16" && aws_vpc.main.enable_dns_support && aws_vpc.main.enable_dns_hostnames
    error_message = "VPC default 10.42.0.0/16 com DNS ligado"
  }

  assert {
    condition     = aws_subnet.public.cidr_block == "10.42.1.0/24" && aws_subnet.public.map_public_ip_on_launch
    error_message = "subnet pública default 10.42.1.0/24 com IP público"
  }

  assert {
    condition     = one(aws_route_table.public.route).cidr_block == "0.0.0.0/0"
    error_message = "route table pública com rota default para o IGW"
  }

  # SG default da VPC sem regra alguma: ingress/egress são Optional+Computed
  # e sem regra no config o conjunto só é conhecido após apply; a ausência
  # de regra no código é coberta pelo contract check que lê o bloco do
  # recurso (FIX-IAC-AWS-27), não por assert aqui.
}

# FIX-IAC-AWS-41 (Terra 91): defaults implicitos de VPC/subnet publica
# declarados e assertivados. Tenancy dedicada, bloco IPv6 gerado ou
# IPv6/DNS64 na subnet passaria despercebido; valores iguais aos
# defaults vigentes, comportamento nao muda. Mock nao prova rede real.
run "defaults_rede_defaults_explicitos" {
  command = plan

  assert {
    condition = (
      aws_vpc.main.instance_tenancy == "default" &&
      aws_vpc.main.assign_generated_ipv6_cidr_block == false
    )
    error_message = "VPC com tenancy default e sem bloco IPv6 gerado"
  }

  assert {
    condition = (
      aws_subnet.public.assign_ipv6_address_on_creation == false &&
      aws_subnet.public.enable_dns64 == false
    )
    error_message = "subnet publica sem IPv6 na criacao e sem DNS64"
  }
}

# FIX-IAC-AWS-27 (Terra 91): exposição de entrada do SG da app nos defaults.
# Só havia assert de ausência de SSH (opt_ins) e de egress; uma porta
# pública nova (ex.: 3005/3006 das métricas) passaria despercebida.
run "defaults_sg_app_ingress" {
  command = plan

  assert {
    condition     = length(aws_security_group.app.ingress) == 2
    error_message = "SG da app deve ter exatamente 2 regras de ingress por default"
  }

  assert {
    condition     = toset([for r in aws_security_group.app.ingress : r.from_port]) == toset([80, 443])
    error_message = "ingress público do SG da app é só HTTP 80 e HTTPS 443"
  }

  assert {
    condition = alltrue([
      for r in aws_security_group.app.ingress :
      r.protocol == "tcp" && r.from_port == r.to_port &&
      length(r.cidr_blocks) == 1 && contains(r.cidr_blocks, "0.0.0.0/0")
    ])
    error_message = "regras de ingress são TCP de porta única para 0.0.0.0/0"
  }
}

# FIX-IAC-AWS-36 (Terra 91): exposição completa do SG da app nos
# defaults. O ingress já tinha portas/protocolo/CIDR IPv4 conferidos e
# o egress só contagem/protocolo: abrir IPv6 (::/0), regra self ou por
# prefix list/security group, ou mudar portas/CIDR do egress total
# passaria despercebido. Aqui a superfície inteira é assertivada —
# ingress só 80/443 IPv4 público, egress único total IPv4 (default
# intencional, restrito é opt-in) e nenhum canal lateral. O mock não
# prova comportamento real do SG na AWS.
run "defaults_sg_app_exposicao_completa" {
  command = plan

  assert {
    condition = (
      aws_security_group.app.description == "Birth Hub 360 app node: HTTP/HTTPS publico; SSH restrito por allowed_ssh_cidr." &&
      toset([for r in aws_security_group.app.ingress : r.description]) == toset(["HTTP", "HTTPS"])
    )
    error_message = "SG da app descrito como HTTP/HTTPS público com SSH restrito, regras nomeadas HTTP e HTTPS"
  }

  assert {
    condition = alltrue([
      for r in aws_security_group.app.ingress :
      length(coalesce(r.ipv6_cidr_blocks, [])) == 0 &&
      length(coalesce(r.prefix_list_ids, [])) == 0 &&
      length(coalesce(r.security_groups, [])) == 0 &&
      coalesce(r.self, false) == false
    ])
    error_message = "ingress do SG da app sem IPv6, prefix list, security group de origem nem regra self"
  }

  assert {
    condition = (
      length(aws_security_group.app.egress) == 1 &&
      one(aws_security_group.app.egress).description == "saida total (default)" &&
      one(aws_security_group.app.egress).from_port == 0 &&
      one(aws_security_group.app.egress).to_port == 0 &&
      one(aws_security_group.app.egress).protocol == "-1" &&
      length(one(aws_security_group.app.egress).cidr_blocks) == 1 &&
      contains(one(aws_security_group.app.egress).cidr_blocks, "0.0.0.0/0") &&
      length(coalesce(one(aws_security_group.app.egress).ipv6_cidr_blocks, [])) == 0 &&
      length(coalesce(one(aws_security_group.app.egress).prefix_list_ids, [])) == 0 &&
      length(coalesce(one(aws_security_group.app.egress).security_groups, [])) == 0 &&
      coalesce(one(aws_security_group.app.egress).self, false) == false
    )
    error_message = "egress default é a regra única total IPv4, sem IPv6, prefix list, security group de destino nem regra self"
  }
}

# FIX-IAC-AWS-35 (Terra 91): identidade dos recursos sempre presentes.
# Nomes de IAM/SNS/alarmes/cofre/plano/seleção e tags da EC2 já eram
# conferidos, mas o nome do SG da app, as tags Name de rede/EIP/bucket e
# a AZ da subnet pública não: renomear o SG (força replacement num apply
# futuro), perder a identificação dos recursos de rede ou mover o nó de
# AZ passaria despercebido. As default_tags do provider não são
# assertáveis aqui (mock não as aplica em tags_all) — seguem no contract
# de texto sobre providers.tf. O mock não prova recurso real na AWS.
run "defaults_identidade_rede" {
  command = plan

  assert {
    condition     = aws_subnet.public.availability_zone == "sa-east-1a"
    error_message = "subnet pública fica na primeira AZ disponível da região"
  }

  assert {
    condition = (
      length(aws_vpc.main.tags) == 1 &&
      aws_vpc.main.tags.Name == "birthhub-360-prod-vpc" &&
      length(aws_internet_gateway.main.tags) == 1 &&
      aws_internet_gateway.main.tags.Name == "birthhub-360-prod-igw" &&
      length(aws_subnet.public.tags) == 1 &&
      aws_subnet.public.tags.Name == "birthhub-360-prod-public-sa-east-1a" &&
      length(aws_route_table.public.tags) == 1 &&
      aws_route_table.public.tags.Name == "birthhub-360-prod-rt-public"
    )
    error_message = "VPC, IGW, subnet pública e route table nomeados pelo padrão projeto-ambiente"
  }

  assert {
    condition = (
      aws_security_group.app.name == "birthhub-360-prod-app-sg" &&
      length(aws_security_group.app.tags) == 1 &&
      aws_security_group.app.tags.Name == "birthhub-360-prod-app-sg" &&
      length(aws_default_security_group.default.tags) == 1 &&
      aws_default_security_group.default.tags.Name == "birthhub-360-prod-default-sg-restricted"
    )
    error_message = "SG da app nomeado e SG default identificado como restrito"
  }

  assert {
    condition = (
      length(aws_eip.app.tags) == 1 &&
      aws_eip.app.tags.Name == "birthhub-360-prod-app-eip" &&
      length(aws_s3_bucket.backups.tags) == 1 &&
      aws_s3_bucket.backups.tags.Name == "birthhub-360-prod-backups"
    )
    error_message = "EIP e bucket de backups nomeados pelo padrão projeto-ambiente"
  }
}

run "defaults_compute_iam" {
  command = plan

  assert {
    condition     = aws_instance.app.instance_type == "t3.small" && aws_instance.app.ebs_optimized
    error_message = "EC2 default t3.small com EBS otimizado"
  }

  assert {
    condition     = one(aws_instance.app.root_block_device).volume_size == 60 && one(aws_instance.app.root_block_device).volume_type == "gp3"
    error_message = "volume raiz default 60 GB gp3"
  }

  assert {
    condition     = aws_eip.app.domain == "vpc"
    error_message = "EIP no domínio VPC"
  }

  assert {
    condition = (
      endswith(aws_iam_role_policy_attachment.app_ssm.policy_arn, "AmazonSSMManagedInstanceCore") &&
      endswith(aws_iam_role_policy_attachment.app_cw_agent.policy_arn, "CloudWatchAgentServerPolicy")
    )
    error_message = "role da instância só com SSM e CloudWatch Agent gerenciados"
  }
}

# FIX-IAC-AWS-34 (Terra 91): endurecimento e bootstrap da EC2 nos
# defaults. Tipo/volume/EIP e, no run de opt-ins, http_tokens e volume
# criptografado já eram conferidos; a origem da AMI, o restante do
# metadata_options, o user_data e as tags da instância não. Trocar o
# dono/filtro da AMI, afrouxar o hop limit do IMDS, esvaziar o bootstrap
# ou perder a tag Backup=daily passaria despercebido. O mock não prova
# boot real nem que a AMI exista na AWS.
run "defaults_ec2_endurecimento" {
  command = plan

  assert {
    condition = (
      data.aws_ami.al2023.most_recent == true &&
      length(data.aws_ami.al2023.owners) == 1 &&
      contains(data.aws_ami.al2023.owners, "amazon") &&
      length(data.aws_ami.al2023.filter) == 2 &&
      anytrue([
        for f in data.aws_ami.al2023.filter :
        f.name == "name" && contains(f.values, "al2023-ami-2023.*-x86_64")
      ]) &&
      anytrue([
        for f in data.aws_ami.al2023.filter :
        f.name == "virtualization-type" && contains(f.values, "hvm")
      ])
    )
    error_message = "AMI é a AL2023 x86_64 hvm mais recente do dono amazon"
  }

  assert {
    condition     = aws_instance.app.ami == data.aws_ami.al2023.id
    error_message = "EC2 usa a AMI resolvida pelo data source al2023"
  }

  assert {
    condition = (
      one(aws_instance.app.metadata_options).http_tokens == "required" &&
      one(aws_instance.app.metadata_options).http_endpoint == "enabled" &&
      one(aws_instance.app.metadata_options).http_put_response_hop_limit == 1
    )
    error_message = "IMDSv2 obrigatório, endpoint ligado e hop limit 1"
  }

  assert {
    condition = (
      strcontains(aws_instance.app.user_data, "#!/bin/bash") &&
      strcontains(aws_instance.app.user_data, "set -e") &&
      strcontains(aws_instance.app.user_data, "dnf install -y docker") &&
      strcontains(aws_instance.app.user_data, "systemctl enable --now docker") &&
      strcontains(aws_instance.app.user_data, "usermod -aG docker ec2-user")
    )
    error_message = "user_data instala e habilita o Docker para o ec2-user"
  }

  assert {
    condition = (
      length(aws_instance.app.tags) == 2 &&
      aws_instance.app.tags.Name == "birthhub-360-prod-app" &&
      aws_instance.app.tags.Backup == "daily"
    )
    error_message = "EC2 nomeada e com a tag Backup=daily da seleção de backup"
  }
}

# FIX-IAC-AWS-28 (Terra 91): fiação IAM sempre presente. Antes só os
# sufixos das duas policies gerenciadas da app eram conferidos: trocar a
# role de um attachment/profile, o principal de assume-role ou as policies
# do AWS Backup passaria despercebido. O mock continua sem provar IAM
# efetiva na AWS; aqui a configuração planejada é assertivada por inteiro.
run "defaults_iam_fiacao" {
  command = plan

  assert {
    condition = (
      aws_iam_role.app.name == "birthhub-360-prod-app-role" &&
      aws_iam_instance_profile.app.name == "birthhub-360-prod-app-profile" &&
      aws_iam_instance_profile.app.role == aws_iam_role.app.name &&
      aws_instance.app.iam_instance_profile == aws_iam_instance_profile.app.name
    )
    error_message = "EC2 deve usar o instance profile ligado à role da app"
  }

  assert {
    condition = (
      aws_iam_role_policy_attachment.app_ssm.role == aws_iam_role.app.name &&
      aws_iam_role_policy_attachment.app_ssm.policy_arn == "arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore" &&
      aws_iam_role_policy_attachment.app_cw_agent.role == aws_iam_role.app.name &&
      aws_iam_role_policy_attachment.app_cw_agent.policy_arn == "arn:aws:iam::aws:policy/CloudWatchAgentServerPolicy"
    )
    error_message = "role da app só com SSM e CloudWatch Agent gerenciados, ligados a ela"
  }

  assert {
    condition = (
      length(data.aws_iam_policy_document.ec2_assume.statement) == 1 &&
      contains(one(data.aws_iam_policy_document.ec2_assume.statement).actions, "sts:AssumeRole") &&
      one(one(data.aws_iam_policy_document.ec2_assume.statement).principals).type == "Service" &&
      contains(one(one(data.aws_iam_policy_document.ec2_assume.statement).principals).identifiers, "ec2.amazonaws.com")
    )
    error_message = "assume-role da app é só do serviço EC2"
  }

  assert {
    condition = (
      aws_iam_role.backup.name == "birthhub-360-prod-backup-role" &&
      length(jsondecode(aws_iam_role.backup.assume_role_policy).Statement) == 1 &&
      jsondecode(aws_iam_role.backup.assume_role_policy).Statement[0].Action == "sts:AssumeRole" &&
      jsondecode(aws_iam_role.backup.assume_role_policy).Statement[0].Effect == "Allow" &&
      jsondecode(aws_iam_role.backup.assume_role_policy).Statement[0].Principal.Service == "backup.amazonaws.com"
    )
    error_message = "assume-role do Backup é só do serviço AWS Backup"
  }

  assert {
    condition = (
      aws_iam_role_policy_attachment.backup.role == aws_iam_role.backup.name &&
      aws_iam_role_policy_attachment.backup.policy_arn == "arn:aws:iam::aws:policy/service-role/AWSBackupServiceRolePolicyForBackup" &&
      aws_iam_role_policy_attachment.backup_restores.role == aws_iam_role.backup.name &&
      aws_iam_role_policy_attachment.backup_restores.policy_arn == "arn:aws:iam::aws:policy/service-role/AWSBackupServiceRolePolicyForRestores"
    )
    error_message = "role do Backup só com as policies gerenciadas de backup e restore, ligadas a ela"
  }
}

run "defaults_observabilidade" {
  command = plan

  assert {
    condition     = aws_sns_topic.alarms.kms_master_key_id == "alias/aws/sns"
    error_message = "tópico SNS de alarmes criptografado com alias/aws/sns"
  }

  assert {
    condition = (
      aws_cloudwatch_metric_alarm.instance_status.threshold == 0 &&
      aws_cloudwatch_metric_alarm.instance_status.evaluation_periods == 2 &&
      aws_cloudwatch_metric_alarm.instance_status.period == 300 &&
      aws_cloudwatch_metric_alarm.instance_status.statistic == "Maximum"
    )
    error_message = "alarme de status check: threshold 0, 2×300s, Maximum"
  }

  assert {
    condition = (
      aws_cloudwatch_metric_alarm.cpu_high.threshold == 80 &&
      aws_cloudwatch_metric_alarm.cpu_high.evaluation_periods == 3 &&
      aws_cloudwatch_metric_alarm.cpu_high.period == 300 &&
      aws_cloudwatch_metric_alarm.cpu_high.statistic == "Average"
    )
    error_message = "alarme de CPU: 80%, 3×300s, Average"
  }
}

run "defaults_storage_backup" {
  command = plan

  assert {
    condition     = aws_backup_vault.main.force_destroy == false
    error_message = "cofre de backup sem force_destroy"
  }

  assert {
    condition     = one(aws_s3_bucket_versioning.backups.versioning_configuration).status == "Enabled"
    error_message = "versionamento do bucket de backups ligado"
  }

  assert {
    condition = (
      aws_s3_bucket_public_access_block.backups.block_public_acls &&
      aws_s3_bucket_public_access_block.backups.block_public_policy &&
      aws_s3_bucket_public_access_block.backups.ignore_public_acls &&
      aws_s3_bucket_public_access_block.backups.restrict_public_buckets
    )
    error_message = "bloqueio total de acesso público no bucket de backups"
  }

  assert {
    condition     = one(one(aws_s3_bucket_lifecycle_configuration.backups.rule).expiration).days == 90
    error_message = "expiração S3 default de 90 dias"
  }

  assert {
    condition = (
      one(aws_backup_plan.daily.rule).schedule == "cron(0 5 * * ? *)" &&
      one(one(aws_backup_plan.daily.rule).lifecycle).delete_after == 30
    )
    error_message = "plano de backup diário 05:00 UTC com retenção de 30 dias"
  }
}

# FIX-IAC-AWS-29 (Terra 91): fiação entre os recursos sempre presentes.
# Plano/vault de backup, EIP, VPC/subnet/rota e SG já tinham assertivas
# isoladas, mas nenhum alvo de associação era conferido: a seleção do
# AWS Backup podia apontar para outra instância/role/plano, o EIP podia
# associar a outra instância e a rota pública podia sair por outro
# gateway sem teste reprovar — backup/alcance quebrados em silêncio.
# command = apply mock (state simulado local, sem credencial/AWS) porque
# IDs computados não são conhecidos em plano no Terraform 1.9.8; a role
# do Backup ganha ARN próprio via override para não confundir com o ARN
# mockado comum a todas as roles. O mock não prova recurso real na AWS.
run "defaults_fiacao_recursos" {
  command = apply

  override_resource {
    target = aws_iam_role.backup
    values = {
      arn = "arn:aws:iam::123456789012:role/birthhub-360-prod-backup-role"
    }
  }

  assert {
    condition = (
      aws_internet_gateway.main.vpc_id == aws_vpc.main.id &&
      aws_subnet.public.vpc_id == aws_vpc.main.id &&
      aws_route_table.public.vpc_id == aws_vpc.main.id &&
      aws_security_group.app.vpc_id == aws_vpc.main.id &&
      aws_default_security_group.default.vpc_id == aws_vpc.main.id
    )
    error_message = "IGW, subnet pública, route table, SG da app e SG default pertencem à VPC principal"
  }

  assert {
    condition = (
      one(aws_route_table.public.route).gateway_id == aws_internet_gateway.main.id &&
      aws_route_table_association.public.subnet_id == aws_subnet.public.id &&
      aws_route_table_association.public.route_table_id == aws_route_table.public.id
    )
    error_message = "rota default sai pelo IGW e a associação liga subnet pública à route table pública"
  }

  assert {
    condition = (
      aws_instance.app.subnet_id == aws_subnet.public.id &&
      contains(aws_instance.app.vpc_security_group_ids, aws_security_group.app.id) &&
      length(aws_instance.app.vpc_security_group_ids) == 1
    )
    error_message = "EC2 fica na subnet pública só com o SG da app"
  }

  assert {
    condition = (
      aws_eip_association.app.instance_id == aws_instance.app.id &&
      aws_eip_association.app.allocation_id == aws_eip.app.id
    )
    error_message = "EIP associado à EC2 da app"
  }

  assert {
    condition = (
      aws_backup_selection.ec2.name == "birthhub-360-prod-ec2" &&
      aws_backup_selection.ec2.plan_id == aws_backup_plan.daily.id &&
      aws_backup_selection.ec2.iam_role_arn == "arn:aws:iam::123456789012:role/birthhub-360-prod-backup-role" &&
      aws_backup_selection.ec2.resources == toset(["arn:aws:ec2:sa-east-1:123456789012:instance/i-0123456789abcdef0"])
    )
    error_message = "seleção do AWS Backup cobre só a EC2 da app, no plano diário e com a role do Backup"
  }
}

# FIX-IAC-AWS-30 (Terra 91): fiação dos alarmes sempre presentes. Só
# FIX-IAC-AWS-38 (Terra 91): proteções que eram só default implícito.
# O bucket de backups não declarava force_destroy (state e cofre já
# declaravam false) e os alarmes da EC2 não declaravam
# treat_missing_data nem tinham a descrição conferida: ligar
# force_destroy apagaria os backups num destroy e trocar o tratamento
# de métrica ausente mudaria o disparo sem teste reprovar. Valores
# explícitos iguais aos defaults vigentes — comportamento não muda;
# "breaching" nos alarmes segue decisão operacional separada.
run "defaults_protecoes_explicitas" {
  command = plan

  assert {
    condition     = aws_s3_bucket.backups.force_destroy == false
    error_message = "bucket de backups sem force_destroy (destroy nunca apaga os backups)"
  }

  assert {
    condition = (
      aws_cloudwatch_metric_alarm.instance_status.treat_missing_data == "missing" &&
      aws_cloudwatch_metric_alarm.cpu_high.treat_missing_data == "missing"
    )
    error_message = "alarmes da EC2 com treat_missing_data missing explícito (métrica ausente não dispara nem recupera)"
  }

  assert {
    condition = (
      aws_cloudwatch_metric_alarm.instance_status.alarm_description == "Falha de status check da instancia EC2 de producao." &&
      aws_cloudwatch_metric_alarm.cpu_high.alarm_description == "CPU > 80% por 15min na EC2 de producao."
    )
    error_message = "descrições dos alarmes da EC2 exatas (quem recebe o SNS sabe o que disparou)"
  }
}

# FIX-IAC-AWS-42 (Terra 91): defaults implícitos de alarmes/SNS/IAM
# tornados explícitos. actions_enabled/datapoints_to_alarm dos alarmes,
# fifo_topic/content_based_deduplication do SNS e
# max_session_duration/path/force_detach_policies das roles (app e
# Backup) e path do instance profile não eram declarados nem
# assertivados: desligar as ações calaria o alarme com assinatura
# ativa, afrouxar datapoints dispararia com menos períodos violando,
# virar FIFO quebraria a assinatura de e-mail e alongar a sessão da
# role ampliaria a janela de credencial. Valores iguais aos defaults
# vigentes — comportamento não muda. O mock não prova entrega de
# alarme nem IAM efetiva na AWS.
run "defaults_alarmes_iam_defaults_explicitos" {
  command = plan

  assert {
    condition = (
      aws_cloudwatch_metric_alarm.instance_status.actions_enabled == true &&
      aws_cloudwatch_metric_alarm.cpu_high.actions_enabled == true
    )
    error_message = "alarmes da EC2 com ações ligadas (desligar calaria o SNS com assinatura ativa)"
  }

  assert {
    condition = (
      aws_cloudwatch_metric_alarm.instance_status.datapoints_to_alarm == aws_cloudwatch_metric_alarm.instance_status.evaluation_periods &&
      aws_cloudwatch_metric_alarm.cpu_high.datapoints_to_alarm == aws_cloudwatch_metric_alarm.cpu_high.evaluation_periods
    )
    error_message = "datapoints_to_alarm igual a evaluation_periods nos dois alarmes (todos os períodos violando)"
  }

  assert {
    condition = (
      aws_sns_topic.alarms.fifo_topic == false &&
      aws_sns_topic.alarms.content_based_deduplication == false
    )
    error_message = "SNS de alarmes standard, não FIFO, sem deduplicação por conteúdo"
  }

  assert {
    condition = (
      aws_iam_role.app.max_session_duration == 3600 &&
      aws_iam_role.backup.max_session_duration == 3600 &&
      aws_iam_role.app.path == "/" &&
      aws_iam_role.backup.path == "/" &&
      aws_iam_instance_profile.app.path == "/"
    )
    error_message = "roles app/Backup com sessão de 1h e path raiz; instance profile no path raiz"
  }

  assert {
    condition = (
      aws_iam_role.app.force_detach_policies == false &&
      aws_iam_role.backup.force_detach_policies == false
    )
    error_message = "destroy das roles sem detach forçado de policies"
  }
}

# FIX-IAC-AWS-40 (Terra 91): defaults implícitos da EC2 tornados
# explícitos em compute.tf. IP público, source/dest check, stop pela
# API, comportamento de shutdown, replace por user_data,
# delete_on_termination do volume raiz e tags via IMDS não eram
# declarados nem assertivados: desligar o IP público (nó inalcançável
# até o EIP), desligar o source/dest check (nó virando roteador),
# shutdown terminando a instância ou expor tags no IMDS passaria
# despercebido. Valores iguais aos defaults vigentes — comportamento
# não muda; mudar qualquer um é decisão operacional separada. O mock
# não prova rede/boot reais na AWS.
run "defaults_ec2_defaults_explicitos" {
  command = plan

  assert {
    condition = (
      aws_instance.app.associate_public_ip_address == true &&
      aws_instance.app.source_dest_check == true
    )
    error_message = "EC2 com IP público da subnet e source/dest check ligado (nó não é roteador/NAT)"
  }

  assert {
    condition = (
      aws_instance.app.disable_api_stop == false &&
      aws_instance.app.instance_initiated_shutdown_behavior == "stop" &&
      aws_instance.app.user_data_replace_on_change == false
    )
    error_message = "stop pela API permitido, shutdown do SO para (não termina) e user_data não força replace"
  }

  assert {
    condition     = one(aws_instance.app.root_block_device).delete_on_termination == true
    error_message = "volume raiz apaga no terminate (default vigente explícito; backup é do AWS Backup/S3)"
  }

  assert {
    condition     = one(aws_instance.app.metadata_options).instance_metadata_tags == "disabled"
    error_message = "tags da instância não expostas via IMDS"
  }
}

# threshold/período/estatística eram conferidos: trocar a métrica ou o
# namespace, apontar a dimensão para outra instância ou remover a ação
# SNS (alarme mudo, mesmo com assinatura) passaria despercebido.
# command = apply mock porque ID da instância e ARN do SNS são computados
# e não são conhecidos em plano no Terraform 1.9.8; os valores vêm dos
# mock_resource acima. Fica depois do run de fiação de recursos porque
# runs apply compartilham state no arquivo e o override_resource dele
# precisa valer na criação. O mock não prova entrega real na AWS.
run "defaults_alarmes_fiacao" {
  command = apply

  assert {
    condition = (
      aws_sns_topic.alarms.name == "birthhub-360-prod-alarms" &&
      aws_cloudwatch_metric_alarm.instance_status.alarm_name == "birthhub-360-prod-instance-status-check" &&
      aws_cloudwatch_metric_alarm.instance_status.metric_name == "StatusCheckFailed" &&
      aws_cloudwatch_metric_alarm.instance_status.namespace == "AWS/EC2" &&
      aws_cloudwatch_metric_alarm.instance_status.comparison_operator == "GreaterThanThreshold"
    )
    error_message = "alarme de status observa StatusCheckFailed da EC2 com comparador maior que o threshold"
  }

  assert {
    condition = (
      aws_cloudwatch_metric_alarm.cpu_high.alarm_name == "birthhub-360-prod-cpu-high" &&
      aws_cloudwatch_metric_alarm.cpu_high.metric_name == "CPUUtilization" &&
      aws_cloudwatch_metric_alarm.cpu_high.namespace == "AWS/EC2" &&
      aws_cloudwatch_metric_alarm.cpu_high.comparison_operator == "GreaterThanThreshold"
    )
    error_message = "alarme de CPU observa CPUUtilization da EC2 com comparador maior que o threshold"
  }

  assert {
    condition = (
      aws_cloudwatch_metric_alarm.instance_status.dimensions == tomap({ InstanceId = aws_instance.app.id }) &&
      aws_cloudwatch_metric_alarm.cpu_high.dimensions == tomap({ InstanceId = aws_instance.app.id })
    )
    error_message = "os dois alarmes observam só a EC2 da app"
  }

  assert {
    condition = (
      aws_cloudwatch_metric_alarm.instance_status.alarm_actions == toset([aws_sns_topic.alarms.arn]) &&
      aws_cloudwatch_metric_alarm.instance_status.ok_actions == toset([aws_sns_topic.alarms.arn]) &&
      aws_cloudwatch_metric_alarm.cpu_high.alarm_actions == toset([aws_sns_topic.alarms.arn]) &&
      aws_cloudwatch_metric_alarm.cpu_high.ok_actions == toset([aws_sns_topic.alarms.arn])
    )
    error_message = "disparo e recuperação dos dois alarmes notificam o tópico SNS de alarmes"
  }
}

# FIX-IAC-AWS-31 (Terra 91): fiação de storage/backup sempre presentes.
# Versionamento, bloqueio público, expiração e plano diário já tinham
# assertivas isoladas, mas nenhum alvo era conferido: os sub-recursos S3
# podiam apontar para outro bucket (versionamento/lifecycle/bloqueio no
# bucket errado) e a regra do plano podia mirar outro cofre, sem teste
# reprovar. command = apply mock porque o id do bucket é computado e não
# é conhecido em plano no Terraform 1.9.8. O mock não prova recurso real
# nem retenção efetiva na AWS.
run "defaults_storage_backup_fiacao" {
  command = apply

  assert {
    condition     = aws_s3_bucket.backups.bucket == "birthhub-360-prod-backups-123456789012"
    error_message = "bucket de backups nomeado com projeto, ambiente e account ID"
  }

  assert {
    condition = (
      aws_s3_bucket_versioning.backups.bucket == aws_s3_bucket.backups.id &&
      aws_s3_bucket_server_side_encryption_configuration.backups.bucket == aws_s3_bucket.backups.id &&
      aws_s3_bucket_public_access_block.backups.bucket == aws_s3_bucket.backups.id &&
      aws_s3_bucket_lifecycle_configuration.backups.bucket == aws_s3_bucket.backups.id
    )
    error_message = "versionamento, criptografia, bloqueio público e lifecycle ligados ao bucket de backups"
  }

  assert {
    condition = (
      length(aws_s3_bucket_lifecycle_configuration.backups.rule) == 1 &&
      one(aws_s3_bucket_lifecycle_configuration.backups.rule).id == "expire-old-backups" &&
      one(aws_s3_bucket_lifecycle_configuration.backups.rule).status == "Enabled" &&
      one(one(aws_s3_bucket_lifecycle_configuration.backups.rule).noncurrent_version_expiration).noncurrent_days == 30 &&
      one(one(aws_s3_bucket_lifecycle_configuration.backups.rule).abort_incomplete_multipart_upload).days_after_initiation == 7
    )
    error_message = "lifecycle único e ativo: versões não atuais expiram em 30 dias e upload incompleto é abortado em 7"
  }

  assert {
    condition = (
      aws_backup_vault.main.name == "birthhub-360-prod-backup-vault" &&
      aws_backup_plan.daily.name == "birthhub-360-prod-daily" &&
      one(aws_backup_plan.daily.rule).rule_name == "daily-ec2" &&
      one(aws_backup_plan.daily.rule).target_vault_name == aws_backup_vault.main.name &&
      one(aws_backup_plan.daily.rule).start_window == 60 &&
      one(aws_backup_plan.daily.rule).completion_window == 180
    )
    error_message = "regra diária do plano mira o cofre principal, com janelas de início 60 e conclusão 180 minutos"
  }
}

# FIX-IAC-AWS-26 (Terra 91): fiação dos 5 outputs do módulo principal.
# Só os outputs do bootstrap tinham assertiva; os daqui só eram conferidos
# como texto pelo contract check — trocar app_eip por outro atributo
# passaria despercebido. No Terraform 1.9.8 pinado, valor computado de
# mock_resource/override_resource não é conhecido em command = plan
# (override_during só existe em versão posterior), então este run usa
# command = apply com mock_provider: state simulado local com teardown,
# sem credencial, sem AWS e sem plan/apply real. IP/ID/ARN vêm dos
# defaults de mock_resource acima; bucket/cofre derivam de
# project/environment/account mockado.
run "defaults_outputs" {
  command = apply




  assert {
    condition     = output.app_eip == "203.0.113.10"
    error_message = "output app_eip é o public_ip do EIP da EC2"
  }

  assert {
    condition     = output.app_instance_id == "i-0123456789abcdef0"
    error_message = "output app_instance_id é o id da EC2 single-node"
  }

  assert {
    condition     = output.backups_bucket == "birthhub-360-prod-backups-123456789012"
    error_message = "output backups_bucket é o nome do bucket de backups com account ID"
  }

  assert {
    condition     = output.backup_vault_name == "birthhub-360-prod-backup-vault"
    error_message = "output backup_vault_name é o nome do cofre do plano diário"
  }

  assert {
    condition     = output.alarms_sns_topic_arn == "arn:aws:sns:sa-east-1:123456789012:birthhub-360-prod-alarms"
    error_message = "output alarms_sns_topic_arn é o ARN do tópico SNS de alarmes"
  }
}

# FIX-IAC-AWS-44 (Terra 91): defaults explicitos de backup/SG/versionamento.
# A regra diaria nao declarava fuso (cron assume UTC), backup continuo nem
# opt-in de archive; os SGs nao declaravam revoke_rules_on_delete e o
# versionamento nao declarava mfa_delete — trocar qualquer um deslocaria
# o backup, ligaria PITR/archive com custo, revogaria regras no destroy ou
# exigiria MFA para apagar versao, sem teste reprovar. Valores iguais aos
# defaults vigentes; mudar e decisao operacional separada.
run "defaults_backup_sg_versioning_defaults_explicitos" {
  command = plan

  assert {
    condition = (
      one(aws_backup_plan.daily.rule).schedule_expression_timezone == "UTC" &&
      one(aws_backup_plan.daily.rule).enable_continuous_backup == false &&
      one(one(aws_backup_plan.daily.rule).lifecycle).opt_in_to_archive_for_supported_resources == false
    )
    error_message = "regra diaria em UTC, sem backup continuo e sem opt-in de archive tier"
  }

  assert {
    condition = (
      aws_security_group.app.revoke_rules_on_delete == false &&
      aws_default_security_group.default.revoke_rules_on_delete == false
    )
    error_message = "SGs sem revogar regras no destroy"
  }

  assert {
    condition     = one(aws_s3_bucket_versioning.backups.versioning_configuration).mfa_delete == "Disabled"
    error_message = "versionamento de backups com MFA delete desligado (default explicito)"
  }
}

# FIX-IAC-AWS-45 (Terra 91): defaults explicitos de DNS da VPC/subnets.
# A VPC nao declarava metricas de uso de enderecos e as subnets nao
# declaravam tipo de hostname privado nem registros A/AAAA de
# resource-name — ligar metrica (custo), trocar o hostname para
# resource-name ou ligar os registros mudaria o DNS interno do no sem
# teste reprovar. Valores iguais aos defaults vigentes; mudar e decisao
# operacional separada. Subnet privada ligada so neste run (opt-in).
run "defaults_rede_dns_defaults_explicitos" {
  command = plan

  variables {
    private_subnet_enabled = true
  }

  assert {
    condition     = aws_vpc.main.enable_network_address_usage_metrics == false
    error_message = "VPC sem metricas de uso de enderecos de rede (default explicito)"
  }

  assert {
    condition = (
      aws_subnet.public.private_dns_hostname_type_on_launch == "ip-name" &&
      aws_subnet.public.enable_resource_name_dns_a_record_on_launch == false &&
      aws_subnet.public.enable_resource_name_dns_aaaa_record_on_launch == false
    )
    error_message = "subnet publica com hostname ip-name e sem registros A/AAAA de resource-name"
  }

  assert {
    condition = (
      aws_subnet.private[0].private_dns_hostname_type_on_launch == "ip-name" &&
      aws_subnet.private[0].enable_resource_name_dns_a_record_on_launch == false &&
      aws_subnet.private[0].enable_resource_name_dns_aaaa_record_on_launch == false
    )
    error_message = "subnet privada com hostname ip-name e sem registros A/AAAA de resource-name"
  }
}

# FIX-IAC-AWS-46 (Terra 91): defaults explicitos restantes da EC2.
# A instancia nao declarava tenancy, hibernacao, enclave Nitro,
# auto-recovery nem o baseline gp3 (IOPS/throughput) do volume raiz —
# tenancy dedicada, hibernacao/enclave ligados, auto-recovery desligado
# ou IOPS/throughput acima do piso mudaria custo/comportamento sem
# teste reprovar. Valores iguais aos defaults vigentes; mudar e
# decisao operacional separada.
run "defaults_ec2_tenancy_hibernacao_enclave_gp3" {
  command = plan

  assert {
    condition = (
      aws_instance.app.tenancy == "default" &&
      aws_instance.app.hibernation == false &&
      one(aws_instance.app.enclave_options).enabled == false &&
      one(aws_instance.app.maintenance_options).auto_recovery == "default"
    )
    error_message = "EC2 com tenancy default, sem hibernacao/enclave e auto-recovery padrao"
  }

  assert {
    condition = (
      one(aws_instance.app.root_block_device).iops == 3000 &&
      one(aws_instance.app.root_block_device).throughput == 125
    )
    error_message = "volume raiz gp3 no baseline incluso (3000 IOPS / 125 MiB/s)"
  }
}

run "defaults_object_lock_assinatura_senha_defaults_explicitos" {
  command = plan

  assert {
    condition     = aws_s3_bucket.backups.object_lock_enabled == false
    error_message = "bucket de backups sem Object Lock (default explicito, FIX-IAC-AWS-49)"
  }

  assert {
    condition     = aws_sns_topic.alarms.signature_version == 1
    error_message = "topico SNS de alarmes com assinatura versao 1 (default explicito, FIX-IAC-AWS-49)"
  }

  assert {
    condition     = aws_instance.app.get_password_data == false
    error_message = "EC2 sem recuperar senha de administrador via API (default explicito, FIX-IAC-AWS-49)"
  }
}

# FIX-IAC-AWS-50 (Terra 91): defaults explicitos de IMDS IPv6, tracing
# SNS e delete marker do lifecycle. A EC2 nao declarava o protocolo do
# IMDS (IPv6 desligado), o topico SNS nao declarava o tracing X-Ray
# (PassThrough) e a regra de lifecycle nao declarava o tratamento do
# delete marker expirado — habilitar qualquer um mudaria exposicao do
# metadata, amostragem ou apagamento sem teste reprovar. Valores
# iguais aos defaults vigentes; mudar e decisao operacional separada.
run "defaults_imds_ipv6_tracing_sns_delete_marker" {
  command = plan

  assert {
    condition     = one(aws_instance.app.metadata_options).http_protocol_ipv6 == "disabled"
    error_message = "IMDS so via IPv4, sem endpoint IPv6 (default explicito, FIX-IAC-AWS-50)"
  }

  assert {
    condition     = aws_sns_topic.alarms.tracing_config == "PassThrough"
    error_message = "topico SNS de alarmes com tracing PassThrough (default explicito, FIX-IAC-AWS-50)"
  }

  assert {
    condition     = one(one(aws_s3_bucket_lifecycle_configuration.backups.rule).expiration).expired_object_delete_marker == false
    error_message = "lifecycle de backups sem remover delete marker expirado (default explicito, FIX-IAC-AWS-50)"
  }
}

# FIX-IAC-AWS-51 (Terra 91): defaults explicitos de DNS privado da EC2,
# pool do EIP, acoes de dados insuficientes dos alarmes e tamanho
# minimo de transicao do lifecycle. A instancia nao declarava as
# opcoes de DNS privado (ip-name, sem A/AAAA de resource-name), o EIP
# nao declarava o pool publico da Amazon, os alarmes nao declaravam a
# ausencia de acao em INSUFFICIENT_DATA e o lifecycle nao declarava o
# minimo de 128K para transicao — mudar qualquer um mudaria DNS
# interno, origem do IP, notificacao ou custo sem teste reprovar.
# Valores iguais aos defaults vigentes; mudar e decisao separada.
run "defaults_dns_privado_eip_insufficient_data_transicao" {
  command = plan

  assert {
    condition = (
      one(aws_instance.app.private_dns_name_options).hostname_type == "ip-name" &&
      one(aws_instance.app.private_dns_name_options).enable_resource_name_dns_a_record == false &&
      one(aws_instance.app.private_dns_name_options).enable_resource_name_dns_aaaa_record == false
    )
    error_message = "EC2 com hostname ip-name e sem registros A/AAAA de resource-name (default explicito, FIX-IAC-AWS-51)"
  }

  assert {
    condition     = aws_eip.app.public_ipv4_pool == "amazon"
    error_message = "EIP do pool publico da Amazon (default explicito, FIX-IAC-AWS-51)"
  }

  assert {
    condition = (
      length(aws_cloudwatch_metric_alarm.instance_status.insufficient_data_actions) == 0 &&
      length(aws_cloudwatch_metric_alarm.cpu_high.insufficient_data_actions) == 0
    )
    error_message = "alarmes da EC2 sem acao em INSUFFICIENT_DATA (default explicito, FIX-IAC-AWS-51)"
  }

  assert {
    condition     = aws_s3_bucket_lifecycle_configuration.backups.transition_default_minimum_object_size == "all_storage_classes_128K"
    error_message = "lifecycle de backups com minimo de transicao de 128K (default explicito, FIX-IAC-AWS-51)"
  }
}

# FIX-IAC-AWS-52 (Terra 91): defaults explicitos restantes de
# rede/compute. As route tables nao declaravam a ausencia de
# propagacao de rotas de virtual gateway, a associacao do EIP nao
# declarava que nao rouba o endereco de outra instancia e a EC2 nao
# declarava a preferencia aberta de reserva de capacidade — mudar
# qualquer um mudaria roteamento/enderecamento/capacidade sem teste
# reprovar. Valores iguais aos defaults vigentes; mudar e decisao
# operacional separada. Severidade/cron da associacao SSM e escopo de
# filtro da assinatura SNS assertivados no opt_ins.
run "defaults_propagacao_reassociacao_reserva" {
  command = plan

  variables {
    private_subnet_enabled = true
  }

  assert {
    condition     = aws_eip_association.app.allow_reassociation == false
    error_message = "associacao do EIP sem roubar o endereco de outra instancia (default explicito, FIX-IAC-AWS-52)"
  }

  assert {
    condition     = one(aws_instance.app.capacity_reservation_specification).capacity_reservation_preference == "open"
    error_message = "EC2 com preferencia aberta de reserva de capacidade (default explicito, FIX-IAC-AWS-52)"
  }

  assert {
    condition = (
      length(aws_route_table.public.propagating_vgws) == 0 &&
      length(aws_route_table.private[0].propagating_vgws) == 0
    )
    error_message = "route tables publica/privada sem propagacao de rotas de virtual gateway (default explicito, FIX-IAC-AWS-52)"
  }
}

# FIX-IAC-AWS-53 (Terra 91): defaults explicitos restantes de
# subnet/EIP/backup. As subnets nao declaravam que nao sao
# IPv6-native, o EIP nao declarava o grupo de borda da propria regiao
# e a regra diaria de backup nao declarava a ausencia de tags extras
# nos recovery points — mudar qualquer um removeria o IPv4 do no,
# anunciaria o EIP fora da regiao ou etiquetaria os backups sem teste
# reprovar. Valores iguais aos defaults vigentes; mudar e decisao
# operacional separada. Alertas do budget so por e-mail (sem SNS)
# assertivados no opt_ins.
run "defaults_ipv6_native_border_group_recovery_tags" {
  command = plan

  variables {
    private_subnet_enabled = true
  }

  assert {
    condition = (
      aws_subnet.public.ipv6_native == false &&
      aws_subnet.private[0].ipv6_native == false
    )
    error_message = "subnets publica/privada dual-stack IPv4, nao IPv6-native (default explicito, FIX-IAC-AWS-53)"
  }

  assert {
    condition     = aws_eip.app.network_border_group == var.aws_region
    error_message = "EIP anunciado no grupo de borda da propria regiao (default explicito, FIX-IAC-AWS-53)"
  }

  assert {
    condition     = length(one(aws_backup_plan.daily.rule).recovery_point_tags) == 0
    error_message = "regra diaria de backup sem tags extras nos recovery points (default explicito, FIX-IAC-AWS-53)"
  }
}

# FIX-IAC-AWS-54 (Terra 91): defaults explicitos restantes de
# compute/backup. A EC2 nao declarava nenhum endereco IPv6 e a
# selecao do AWS Backup nao declarava a ausencia de exclusoes —
# atribuir IPv6 ao no ou excluir a instancia do backup passaria
# despercebido. Valores iguais aos defaults vigentes; formato
# padrao do Flow Log assertivado no opt_ins e TTL desligado da
# tabela de locks no bootstrap.
run "defaults_ipv6_ec2_selecao_backup_sem_exclusao" {
  command = plan

  assert {
    condition     = aws_instance.app.ipv6_address_count == 0
    error_message = "EC2 sem endereco IPv6 (default explicito, FIX-IAC-AWS-54)"
  }

  assert {
    condition     = length(aws_backup_selection.ec2.not_resources) == 0
    error_message = "selecao do AWS Backup sem exclusoes (default explicito, FIX-IAC-AWS-54)"
  }
}

# FIX-IAC-AWS-55 (Terra 91): defaults explicitos restantes de
# compute/SSM. A EC2 nao declarava a ausencia de IPv6 primario nem
# de IPs privados secundarios e a associacao SSM nao declarava
# versao do documento, sync de compliance nem parametros —
# atribuir endereco extra, fixar versao do documento ou desligar
# o sync passaria despercebido. Valores iguais aos defaults
# vigentes; associacao SSM assertivada no opt_ins.
run "defaults_ipv6_primario_ips_secundarios" {
  command = plan

  assert {
    condition     = aws_instance.app.enable_primary_ipv6 == false
    error_message = "EC2 sem IPv6 primario (default explicito, FIX-IAC-AWS-55)"
  }

  assert {
    condition     = length(aws_instance.app.secondary_private_ips) == 0
    error_message = "EC2 sem IPs privados secundarios (default explicito, FIX-IAC-AWS-55)"
  }
}

# FIX-IAC-AWS-56 (Terra 91): defaults explicitos restantes de
# alarmes/compute. Os alarmes nao declaravam a avaliacao de percentil
# com poucas amostras e a EC2 nao declarava a ausencia de tags extras
# nos volumes — trocar para "ignore" ou etiquetar volume passaria
# despercebido. Valores iguais aos defaults vigentes; alarmes de
# aplicacao assertivados no opt_ins.
run "defaults_avaliacao_percentil_tags_volume" {
  command = plan

  assert {
    condition = (
      aws_cloudwatch_metric_alarm.instance_status.evaluate_low_sample_count_percentiles == "evaluate" &&
      aws_cloudwatch_metric_alarm.cpu_high.evaluate_low_sample_count_percentiles == "evaluate"
    )
    error_message = "alarmes da EC2 avaliando percentil com poucas amostras (default explicito, FIX-IAC-AWS-56)"
  }

  assert {
    condition     = length(aws_instance.app.volume_tags) == 0
    error_message = "EC2 sem tags extras nos volumes (default explicito, FIX-IAC-AWS-56)"
  }
}

run "defaults_data_sources_policy_ami_az" {
  command = plan

  assert {
    condition = (
      data.aws_iam_policy_document.ec2_assume.version == "2012-10-17" &&
      one(data.aws_iam_policy_document.ec2_assume.statement).effect == "Allow"
    )
    error_message = "documento de policy da app na versao vigente, efeito Allow (default explicito, FIX-IAC-AWS-57)"
  }

  assert {
    condition     = data.aws_ami.al2023.include_deprecated == false
    error_message = "AMI depreciada fora da selecao (default explicito, FIX-IAC-AWS-57)"
  }

  assert {
    condition = (
      data.aws_availability_zones.available.state == "available" &&
      data.aws_availability_zones.available.all_availability_zones == false
    )
    error_message = "so AZs disponiveis e habilitadas para a conta (default explicito, FIX-IAC-AWS-57)"
  }
}

run "defaults_sem_copia_filtro_transicao" {
  command = plan

  assert {
    condition = (
      length(aws_backup_plan.daily.advanced_backup_setting) == 0 &&
      length(one(aws_backup_plan.daily.rule).copy_action) == 0
    )
    error_message = "plano de backup sem setting avancado e sem copia para outro cofre/regiao (default explicito, FIX-IAC-AWS-58)"
  }

  assert {
    condition = (
      length(aws_backup_selection.ec2.condition) == 0 &&
      length(aws_backup_selection.ec2.selection_tag) == 0
    )
    error_message = "selecao do AWS Backup so pelos resources, sem condicao/tag (default explicito, FIX-IAC-AWS-58)"
  }

  assert {
    condition = (
      length(aws_s3_bucket_lifecycle_configuration.backups.rule[0].transition) == 0 &&
      length(aws_s3_bucket_lifecycle_configuration.backups.rule[0].noncurrent_version_transition) == 0
    )
    error_message = "lifecycle dos backups sem transicao de classe (default explicito, FIX-IAC-AWS-58)"
  }

  assert {
    condition = (
      aws_sns_topic.alarms.application_success_feedback_sample_rate == 0 &&
      aws_sns_topic.alarms.firehose_success_feedback_sample_rate == 0 &&
      aws_sns_topic.alarms.http_success_feedback_sample_rate == 0 &&
      aws_sns_topic.alarms.lambda_success_feedback_sample_rate == 0 &&
      aws_sns_topic.alarms.sqs_success_feedback_sample_rate == 0
    )
    error_message = "topico SNS sem delivery status logging amostrado (default explicito, FIX-IAC-AWS-58)"
  }

  assert {
    condition = (
      length(data.aws_availability_zones.available.exclude_names) == 0 &&
      length(data.aws_availability_zones.available.exclude_zone_ids) == 0
    )
    error_message = "nenhuma AZ excluida da selecao (default explicito, FIX-IAC-AWS-58)"
  }
}

# FIX-IAC-AWS-59 (Terra 91): ausencias explicitas de politica/filtro/
# boundary nos recursos sempre presentes. O topico SNS nao declarava
# delivery/archive policy nem display_name, os alarmes da EC2 nao
# declaravam unit/extended_statistic/threshold_metric_id e as roles
# app/Backup nao declaravam permissions_boundary/description — filtro
# ou DLQ na assinatura, retry customizado, percentil/unidade no alarme
# ou teto de permissoes na role mudariam entrega/avaliacao/IAM sem
# teste reprovar. Atributos optional-only: ausencia e null em plano.
run "defaults_sem_politica_filtro_boundary" {
  command = plan

  assert {
    condition = (
      aws_sns_topic.alarms.delivery_policy == null &&
      aws_sns_topic.alarms.archive_policy == null &&
      aws_sns_topic.alarms.display_name == null
    )
    error_message = "topico SNS sem delivery/archive policy nem display_name proprio (default explicito, FIX-IAC-AWS-59)"
  }

  assert {
    condition = (
      aws_cloudwatch_metric_alarm.instance_status.unit == null &&
      aws_cloudwatch_metric_alarm.instance_status.extended_statistic == null &&
      aws_cloudwatch_metric_alarm.instance_status.threshold_metric_id == null &&
      aws_cloudwatch_metric_alarm.cpu_high.unit == null &&
      aws_cloudwatch_metric_alarm.cpu_high.extended_statistic == null &&
      aws_cloudwatch_metric_alarm.cpu_high.threshold_metric_id == null
    )
    error_message = "alarmes da EC2 de metrica simples, sem unit/extended_statistic/threshold_metric_id (default explicito, FIX-IAC-AWS-59)"
  }

  assert {
    condition = (
      aws_iam_role.app.permissions_boundary == null &&
      aws_iam_role.app.description == null &&
      aws_iam_role.backup.permissions_boundary == null &&
      aws_iam_role.backup.description == null
    )
    error_message = "roles app/Backup sem permissions_boundary nem description (default explicito, FIX-IAC-AWS-59)"
  }
}

# FIX-IAC-AWS-61 (Terra 91): ausencias explicitas do bucket de backups.
# O bucket nao declarava nem assertava a ausencia dos blocos inline
# legados (cors/grant/lifecycle/logging/object lock/replicacao/
# criptografia/versioning/website) nem os sub-recursos a ausencia de
# expected_bucket_owner/mfa e de data fixa de expiracao — replicacao
# copiaria os backups para outro bucket/regiao, website/grant/cors
# publicaria ou abriria acesso, logging inline desviaria o destino e
# data fixa expiraria tudo num dia so, sem teste reprovar. Bloco
# ausente nao e declaravel neste provider; ausencia travada por
# assertiva (padrao FIX-IAC-AWS-58/60). Atributos optional-only:
# ausencia e null em plano mock.
run "ausencias_explicitas_bucket_de_backups" {
  command = plan

  assert {
    condition = (
      length(aws_s3_bucket.backups.cors_rule) == 0 &&
      length(aws_s3_bucket.backups.grant) == 0 &&
      length(aws_s3_bucket.backups.lifecycle_rule) == 0 &&
      length(aws_s3_bucket.backups.logging) == 0 &&
      length(aws_s3_bucket.backups.object_lock_configuration) == 0 &&
      length(aws_s3_bucket.backups.replication_configuration) == 0 &&
      length(aws_s3_bucket.backups.server_side_encryption_configuration) == 0 &&
      length(aws_s3_bucket.backups.versioning) == 0 &&
      length(aws_s3_bucket.backups.website) == 0
    )
    error_message = "bucket de backups sem CORS/grant/lifecycle/logging/object lock/replicacao/criptografia/versioning/website inline (ausencia explicita, FIX-IAC-AWS-61)"
  }

  assert {
    condition = (
      aws_s3_bucket_versioning.backups.expected_bucket_owner == null &&
      aws_s3_bucket_versioning.backups.mfa == null &&
      aws_s3_bucket_server_side_encryption_configuration.backups.expected_bucket_owner == null
    )
    error_message = "versioning/criptografia dos backups sem expected_bucket_owner nem mfa (ausencia explicita, FIX-IAC-AWS-61)"
  }

  assert {
    condition     = aws_s3_bucket_lifecycle_configuration.backups.rule[0].expiration[0].date == null
    error_message = "lifecycle dos backups expira por dias, sem data fixa (ausencia explicita, FIX-IAC-AWS-61)"
  }
}

# FIX-IAC-AWS-62 (Terra 91): ausencias explicitas restantes nos recursos
# sempre presentes. O topico SNS nao declarava role de feedback de
# sucesso/falha (delivery status logging), o EIP nao declarava IP
# privado associado nem pool proprio, a VPC nao declarava pool IPAM e
# o plano de backup nao declarava cold storage — ligar qualquer um
# mudaria log de entrega, enderecamento ou custo/recuperacao sem teste
# reprovar. Atributos optional-only no provider aws 5.100.0 (schema
# conferido), ausencia = null em plano mock.
run "ausencias_explicitas_feedback_ipam_eip_cold" {
  command = plan

  assert {
    condition = (
      aws_sns_topic.alarms.application_success_feedback_role_arn == null &&
      aws_sns_topic.alarms.application_failure_feedback_role_arn == null &&
      aws_sns_topic.alarms.firehose_success_feedback_role_arn == null &&
      aws_sns_topic.alarms.firehose_failure_feedback_role_arn == null &&
      aws_sns_topic.alarms.http_success_feedback_role_arn == null &&
      aws_sns_topic.alarms.http_failure_feedback_role_arn == null &&
      aws_sns_topic.alarms.lambda_success_feedback_role_arn == null &&
      aws_sns_topic.alarms.lambda_failure_feedback_role_arn == null &&
      aws_sns_topic.alarms.sqs_success_feedback_role_arn == null &&
      aws_sns_topic.alarms.sqs_failure_feedback_role_arn == null
    )
    error_message = "topico SNS sem role de feedback de sucesso/falha em nenhum protocolo (ausencia explicita, FIX-IAC-AWS-62)"
  }

  assert {
    condition = (
      aws_eip.app.associate_with_private_ip == null &&
      aws_eip.app.customer_owned_ipv4_pool == null
    )
    error_message = "EIP sem IP privado associado nem pool proprio/BYOIP (ausencia explicita, FIX-IAC-AWS-62)"
  }

  assert {
    condition = (
      aws_vpc.main.ipv4_ipam_pool_id == null &&
      aws_vpc.main.ipv4_netmask_length == null &&
      aws_vpc.main.ipv6_ipam_pool_id == null &&
      aws_vpc.main.ipv6_netmask_length == null
    )
    error_message = "VPC com CIDR fixo, sem pool IPAM IPv4/IPv6 nem netmask IPAM (ausencia explicita, FIX-IAC-AWS-62)"
  }

  assert {
    condition     = one(aws_backup_plan.daily.rule).lifecycle[0].cold_storage_after == null
    error_message = "plano de backup sem cold storage antes de expirar (ausencia explicita, FIX-IAC-AWS-62)"
  }
}

# FIX-IAC-AWS-63 (Terra 91): ausencias explicitas restantes de compute/
# IAM/alarmes/rede/data sources. A EC2 nao declarava a ausencia de
# spot/launch template/interface propria/volumes extras/cpu_options, as
# roles nao declaravam a ausencia de inline_policy, os alarmes da EC2
# nao declaravam a ausencia de metric_query, a subnet publica nao
# declarava a ausencia de Outpost/LNI e os data sources de AMI/policy
# nao declaravam a ausencia de executable_users/name_regex/uefi_data e
# de source/override/policy_id. Qualquer um mudaria custo,
# disponibilidade, permissao, avaliacao do alarme ou a AMI/policy
# selecionada sem teste reprovar. Bloco ausente nao e declaravel como
# = [] neste provider; ausencia travada por assertiva, sem
# comportamento mudar. DEC-004/BLQ-001 intocados.
run "ausencias_explicitas_spot_inline_metric_query" {
  command = plan

  assert {
    condition = (
      length(aws_instance.app.instance_market_options) == 0 &&
      length(aws_instance.app.launch_template) == 0 &&
      length(aws_instance.app.network_interface) == 0 &&
      length(aws_instance.app.ebs_block_device) == 0 &&
      length(aws_instance.app.ephemeral_block_device) == 0 &&
      length(aws_instance.app.cpu_options) == 0
    )
    error_message = "EC2 on-demand comum, sem spot/launch template/interface propria/volumes extras/cpu_options (ausencia explicita, FIX-IAC-AWS-63)"
  }

  assert {
    condition = (
      length(aws_iam_role.app.inline_policy) == 0 &&
      length(aws_iam_role.backup.inline_policy) == 0
    )
    error_message = "roles app/Backup sem inline_policy, so policies gerenciadas anexadas (ausencia explicita, FIX-IAC-AWS-63)"
  }

  assert {
    condition = (
      length(aws_cloudwatch_metric_alarm.instance_status.metric_query) == 0 &&
      length(aws_cloudwatch_metric_alarm.cpu_high.metric_query) == 0
    )
    error_message = "alarmes da EC2 de metrica simples, sem metric_query (ausencia explicita, FIX-IAC-AWS-63)"
  }

  assert {
    condition = (
      aws_subnet.public.outpost_arn == null &&
      aws_subnet.public.enable_lni_at_device_index == null
    )
    error_message = "subnet publica na AZ da regiao, sem Outpost nem LNI (ausencia explicita, FIX-IAC-AWS-63)"
  }

  assert {
    condition = (
      data.aws_ami.al2023.executable_users == null &&
      data.aws_ami.al2023.name_regex == null &&
      data.aws_ami.al2023.uefi_data == null
    )
    error_message = "AMI selecionada so por owners+filter, sem executable_users/name_regex/uefi_data (ausencia explicita, FIX-IAC-AWS-63)"
  }

  assert {
    condition = (
      data.aws_iam_policy_document.ec2_assume.source_json == null &&
      data.aws_iam_policy_document.ec2_assume.override_json == null &&
      data.aws_iam_policy_document.ec2_assume.policy_id == null &&
      data.aws_iam_policy_document.ec2_assume.source_policy_documents == null &&
      data.aws_iam_policy_document.ec2_assume.override_policy_documents == null
    )
    error_message = "documento de assume-role so com os statements declarados, sem source/override/policy_id (ausencia explicita, FIX-IAC-AWS-63)"
  }
}

# FIX-IAC-AWS-64 (Terra 91): ausencia explicita do alvo da rota. A rota
# publica so declarava cidr+gateway e a privada nao tinha assertiva de
# zero rotas: alvo NAT/peering/transit na publica ou qualquer rota na
# privada (saida/custo) passaria despercebido. A privada e
# Optional+Computed (desconhecida em plano mock sem rota no config):
# ausencia conferida no bloco pelo contract, padrao FIX-IAC-AWS-27.
# So comentario no .tf e assertiva, sem comportamento mudar.
# DEC-004/BLQ-001 intocados.
run "ausencias_explicitas_alvo_rota" {
  command = plan

  assert {
    condition = (
      length(aws_route_table.public.route) == 1 &&
      (one(aws_route_table.public.route).carrier_gateway_id == null || one(aws_route_table.public.route).carrier_gateway_id == "") &&
      (one(aws_route_table.public.route).core_network_arn == null || one(aws_route_table.public.route).core_network_arn == "") &&
      (one(aws_route_table.public.route).destination_prefix_list_id == null || one(aws_route_table.public.route).destination_prefix_list_id == "") &&
      (one(aws_route_table.public.route).egress_only_gateway_id == null || one(aws_route_table.public.route).egress_only_gateway_id == "") &&
      (one(aws_route_table.public.route).ipv6_cidr_block == null || one(aws_route_table.public.route).ipv6_cidr_block == "") &&
      (one(aws_route_table.public.route).local_gateway_id == null || one(aws_route_table.public.route).local_gateway_id == "") &&
      (one(aws_route_table.public.route).nat_gateway_id == null || one(aws_route_table.public.route).nat_gateway_id == "") &&
      (one(aws_route_table.public.route).network_interface_id == null || one(aws_route_table.public.route).network_interface_id == "") &&
      (one(aws_route_table.public.route).transit_gateway_id == null || one(aws_route_table.public.route).transit_gateway_id == "") &&
      (one(aws_route_table.public.route).vpc_endpoint_id == null || one(aws_route_table.public.route).vpc_endpoint_id == "") &&
      (one(aws_route_table.public.route).vpc_peering_connection_id == null || one(aws_route_table.public.route).vpc_peering_connection_id == "")
    )
    error_message = "rota publica unica saindo so pelo IGW, sem alvo alternativo nem destino IPv6/prefix list (ausencia explicita, FIX-IAC-AWS-64)"
  }
}
