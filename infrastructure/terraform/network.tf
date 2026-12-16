# PEND-184 (rascunho): VPC mínima de produção.
# A stack real é um único nó EC2 + Docker Compose (ver docs/operations/DEPLOY_EC2.md);
# RDS/VPC endpoints/NAT Gateway ficam fora do escopo até decisão de arquitetura.

data "aws_availability_zones" "available" {
  state = "available"
}

locals {
  name = "${var.project_name}-${var.environment}"
  az   = data.aws_availability_zones.available.names[0]
}

resource "aws_vpc" "main" {
  cidr_block           = "10.42.0.0/16"
  enable_dns_support   = true
  enable_dns_hostnames = true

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

  tags = { Name = "${local.name}-public-${local.az}" }
}

resource "aws_route_table" "public" {
  vpc_id = aws_vpc.main.id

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

# --- VPC Flow Logs (opt-in, custo) ---
# Auditoria IaC 15/12/2026: rede sem flow logs. Desligado por default para
# não gerar custo sem decisão de orçamento (DEC-004); ao ligar, registra
# ALL (accept+reject) em log group próprio com retenção limitada.

resource "aws_cloudwatch_log_group" "vpc_flow_logs" {
  count = var.vpc_flow_logs_enabled ? 1 : 0

  name              = "/aws/vpc/flow-logs/${local.name}"
  retention_in_days = var.vpc_flow_logs_retention_days

  tags = { Name = "${local.name}-vpc-flow-logs" }
}

data "aws_iam_policy_document" "vpc_flow_logs_assume" {
  count = var.vpc_flow_logs_enabled ? 1 : 0

  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["vpc-flow-logs.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "vpc_flow_logs" {
  count = var.vpc_flow_logs_enabled ? 1 : 0

  name               = "${local.name}-vpc-flow-logs-role"
  assume_role_policy = data.aws_iam_policy_document.vpc_flow_logs_assume[0].json
}

data "aws_iam_policy_document" "vpc_flow_logs_write" {
  count = var.vpc_flow_logs_enabled ? 1 : 0

  statement {
    sid = "WriteFlowLogs"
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

  tags = { Name = "${local.name}-vpc-flow-log" }
}
