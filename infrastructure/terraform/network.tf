# PEND-184 (rascunho): VPC mínima de produção.
# A stack real é um único nó EC2 + Docker Compose (ver docs/operations/DEPLOY_EC2.md);
# RDS/VPC endpoints/NAT Gateway ficam fora do escopo até decisão de arquitetura.

data "aws_availability_zones" "available" {
  state = "available"
  # FIX-IAC-AWS-57: default explicito — so AZs habilitadas para a conta
  # (all=true listaria AZs fora do opt-in e a subnet poderia cair numa).
  all_availability_zones = false
  # FIX-IAC-AWS-58: defaults explicitos — nenhuma AZ excluida da
  # selecao por nome ou ID; excluir AZ mudaria onde a subnet pode cair
  # sem teste reprovar.
  exclude_names    = []
  exclude_zone_ids = []
}

locals {
  name = "${var.project_name}-${var.environment}"
  az   = data.aws_availability_zones.available.names[0]
}

resource "aws_vpc" "main" {
  cidr_block           = "10.42.0.0/16"
  enable_dns_support   = true
  enable_dns_hostnames = true
  # Defaults explicitos (FIX-IAC-AWS-41): tenancy compartilhada e sem
  # bloco IPv6 gerado; ligar qualquer um e decisao operacional separada.
  instance_tenancy                 = "default"
  assign_generated_ipv6_cidr_block = false
  # FIX-IAC-AWS-45: default explicito — metricas de uso de enderecos de
  # rede desligadas (ligar gera metrica/custo e e decisao separada).
  enable_network_address_usage_metrics = false
  # FIX-IAC-AWS-62: ausencia explicita — CIDR fixo acima, sem pool
  # IPAM IPv4/IPv6 nem netmask de alocacao IPAM; trocar a origem do
  # CIDR mudaria o enderecamento da VPC sem teste reprovar. Ausencia
  # travada em teste.

  tags = { Name = "${local.name}-vpc" }
}

resource "aws_internet_gateway" "main" {
  vpc_id = aws_vpc.main.id

  tags = { Name = "${local.name}-igw" }
}

resource "aws_subnet" "public" {
  vpc_id                  = aws_vpc.main.id
  cidr_block              = "10.42.1.0/24"
  availability_zone       = local.az
  map_public_ip_on_launch = true
  # Defaults explicitos (FIX-IAC-AWS-41): sem IPv6/DNS64 na subnet.
  # FIX-IAC-AWS-53: subnet dual-stack IPv4 (nao IPv6-native); virar
  # IPv6-native removeria o IPv4 do no sem teste reprovar.
  ipv6_native                     = false
  assign_ipv6_address_on_creation = false
  enable_dns64                    = false
  # FIX-IAC-AWS-45: defaults explicitos de DNS — hostname privado pelo
  # IP (ip-name) e sem registros A/AAAA de resource-name; trocar o tipo
  # de hostname mudaria o nome DNS interno do no sem teste reprovar.
  private_dns_hostname_type_on_launch            = "ip-name"
  enable_resource_name_dns_a_record_on_launch    = false
  enable_resource_name_dns_aaaa_record_on_launch = false
  # FIX-IAC-AWS-63: ausencia explicita — subnet na AZ da regiao, sem
  # outpost_arn (Outpost e hardware/custo separados) e sem
  # enable_lni_at_device_index (interface local de baixa latencia);
  # idem subnet privada. Ausencia travada em teste.

  tags = { Name = "${local.name}-public-${local.az}" }
}

resource "aws_route_table" "public" {
  vpc_id = aws_vpc.main.id
  # FIX-IAC-AWS-52: default explicito — sem propagacao de rotas de
  # virtual gateway (VPN/Direct Connect sao decisao separada).
  propagating_vgws = []

  # FIX-IAC-AWS-64: ausencia explicita — a unica rota sai pelo IGW, sem
  # alvo alternativo (NAT/peering/transit/carrier/core network/local
  # gateway/ENI/endpoint/egress-only) nem destino IPv6/prefix list;
  # trocar o alvo mudaria a saida da rede. Ausencia travada em teste.
  route {
    cidr_block = "0.0.0.0/0"
    gateway_id = aws_internet_gateway.main.id
  }

  tags = { Name = "${local.name}-rt-public" }
}

resource "aws_route_table_association" "public" {
  subnet_id      = aws_subnet.public.id
  route_table_id = aws_route_table.public.id
}

# --- Subnet privada (opt-in, sem NAT) ---
# Auditoria IaC 15/12/2026: rede só com subnet pública. A privada não tem
# rota para o IGW nem IP público; saída à internet exigiria NAT Gateway
# (custo) — decisão de arquitetura/orçamento separada, não criada aqui.
resource "aws_subnet" "private" {
  count = var.private_subnet_enabled ? 1 : 0

  vpc_id                          = aws_vpc.main.id
  cidr_block                      = "10.42.2.0/24"
  availability_zone               = local.az
  map_public_ip_on_launch         = false
  ipv6_native                     = false # idem subnet publica (FIX-IAC-AWS-53)
  assign_ipv6_address_on_creation = false
  enable_dns64                    = false
  # FIX-IAC-AWS-45: mesmos defaults explicitos de DNS da subnet publica.
  private_dns_hostname_type_on_launch            = "ip-name"
  enable_resource_name_dns_a_record_on_launch    = false
  enable_resource_name_dns_aaaa_record_on_launch = false
  # FIX-IAC-AWS-63: ausencia explicita — sem outpost_arn nem
  # enable_lni_at_device_index (idem subnet publica).

  tags = { Name = "${local.name}-private-${local.az}" }
}

resource "aws_route_table" "private" {
  count = var.private_subnet_enabled ? 1 : 0

  vpc_id = aws_vpc.main.id
  # FIX-IAC-AWS-52: mesmo default explicito da route table publica.
  propagating_vgws = []
  # Sem rota 0.0.0.0/0: só tráfego local da VPC até decisão sobre NAT.
  # FIX-IAC-AWS-64: ausencia explicita — nenhuma rota declarada; rota
  # para NAT (custo) ou peering e decisao separada. Travada em teste.

  tags = { Name = "${local.name}-rt-private" }
}

resource "aws_route_table_association" "private" {
  count = var.private_subnet_enabled ? 1 : 0

  subnet_id      = aws_subnet.private[0].id
  route_table_id = aws_route_table.private[0].id
}

# --- VPC Flow Logs (opt-in, custo) ---
# Auditoria IaC 15/12/2026: rede sem flow logs. Desligado por default para
# não gerar custo sem decisão de orçamento (DEC-004); ao ligar, registra
# ALL (accept+reject) em log group próprio com retenção limitada.

resource "aws_cloudwatch_log_group" "vpc_flow_logs" {
  count = var.vpc_flow_logs_enabled ? 1 : 0

  name              = "/aws/vpc/flow-logs/${local.name}"
  retention_in_days = var.vpc_flow_logs_retention_days
  # FIX-IAC-AWS-43: defaults explicitos — classe standard (consulta
  # completa) e destroy apaga o log group; INFREQUENT_ACCESS/skip_destroy
  # sao decisao operacional separada.
  log_group_class = "STANDARD"
  skip_destroy    = false
  # FIX-IAC-AWS-59: ausencia explicita — sem kms_key_id proprio
  # (criptografia padrao do CloudWatch Logs; chave propria e custo/
  # governanca separados); ausencia travada em teste.

  tags = { Name = "${local.name}-vpc-flow-logs" }
}

data "aws_iam_policy_document" "vpc_flow_logs_assume" {
  count = var.vpc_flow_logs_enabled ? 1 : 0

  version = "2012-10-17" # idem FIX-IAC-AWS-57 (compute.tf)

  statement {
    effect  = "Allow" # idem FIX-IAC-AWS-57
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["vpc-flow-logs.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "vpc_flow_logs" {
  count = var.vpc_flow_logs_enabled ? 1 : 0

  name = "${local.name}-vpc-flow-logs-role"
  # FIX-IAC-AWS-43: mesmos defaults explicitos das roles app/Backup
  # (FIX-IAC-AWS-42) — sessao de 1h, path raiz, sem detach forcado.
  max_session_duration  = 3600
  path                  = "/"
  force_detach_policies = false
  # FIX-IAC-AWS-59: ausencia explicita — sem permissions_boundary nem
  # description (idem role da app em compute.tf).
  # FIX-IAC-AWS-63: ausencia explicita — sem inline_policy (idem role
  # da app em compute.tf); documentos de policy deste arquivo sem
  # source/override/policy_id (idem compute.tf).

  assume_role_policy = data.aws_iam_policy_document.vpc_flow_logs_assume[0].json
}

data "aws_iam_policy_document" "vpc_flow_logs_write" {
  count = var.vpc_flow_logs_enabled ? 1 : 0

  version = "2012-10-17" # idem FIX-IAC-AWS-57 (compute.tf)

  statement {
    sid    = "WriteFlowLogs"
    effect = "Allow" # idem FIX-IAC-AWS-57
    actions = [
      "logs:CreateLogStream",
      "logs:PutLogEvents",
      "logs:DescribeLogGroups",
      "logs:DescribeLogStreams",
    ]
    resources = ["${aws_cloudwatch_log_group.vpc_flow_logs[0].arn}:*"]
  }
}

resource "aws_iam_role_policy" "vpc_flow_logs_write" {
  count = var.vpc_flow_logs_enabled ? 1 : 0

  name   = "${local.name}-vpc-flow-logs-write"
  role   = aws_iam_role.vpc_flow_logs[0].name
  policy = data.aws_iam_policy_document.vpc_flow_logs_write[0].json
}

resource "aws_flow_log" "main" {
  count = var.vpc_flow_logs_enabled ? 1 : 0

  vpc_id               = aws_vpc.main.id
  traffic_type         = "ALL"
  log_destination_type = "cloud-watch-logs"
  log_destination      = aws_cloudwatch_log_group.vpc_flow_logs[0].arn
  iam_role_arn         = aws_iam_role.vpc_flow_logs[0].arn
  # FIX-IAC-AWS-43: default explicito — agregacao de 10min; 60s aumenta
  # volume/custo de logs e e decisao operacional separada.
  max_aggregation_interval = 600
  # FIX-IAC-AWS-54: default explicito — formato padrao v2 do Flow Log
  # (sem campos extras); trocar o formato mudaria o que e registrado
  # e quebraria consultas sobre os logs.
  log_format = "$${version} $${account-id} $${interface-id} $${srcaddr} $${dstaddr} $${srcport} $${dstport} $${protocol} $${packets} $${bytes} $${start} $${end} $${action} $${log-status}"
  # FIX-IAC-AWS-58: ausencia explicita — sem destination_options (sem
  # particionamento Hive nem Parquet; destino CloudWatch Logs em
  # texto); ausencia travada em teste.
  # FIX-IAC-AWS-59: ausencia explicita — sem deliver_cross_account_role
  # (entrega na propria conta; cross-account e decisao separada).
  # FIX-IAC-AWS-62: ausencia explicita — Flow Log da VPC inteira, sem
  # eni_id (so uma interface) nem transit_gateway_id/attachment
  # (sem Transit Gateway); ausencia travada em teste.

  tags = { Name = "${local.name}-vpc-flow-log" }
}

# Security group default da VPC sem nenhuma regra (não usar; o nó usa o SG
# próprio de compute.tf). Evita regra permissiva esquecida no default.
resource "aws_default_security_group" "default" {
  vpc_id = aws_vpc.main.id
  # FIX-IAC-AWS-44: mesmo default explicito do SG da app (compute.tf).
  revoke_rules_on_delete = false

  tags = { Name = "${local.name}-default-sg-restricted" }
}
