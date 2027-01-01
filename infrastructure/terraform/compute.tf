# PEND-184 (rascunho): nó de aplicação EC2 single-node + IAM mínimo.

data "aws_caller_identity" "current" {}

resource "aws_security_group" "app" {
  name        = "${local.name}-app-sg"
  description = "Birth Hub 360 app node: HTTP/HTTPS publico; SSH restrito por allowed_ssh_cidr."
  vpc_id      = aws_vpc.main.id
  # FIX-IAC-AWS-44: default explicito — destroy nao revoga as regras
  # antes (revogar derrubaria HTTP/HTTPS/SSH de um no ainda associado).
  revoke_rules_on_delete = false

  ingress {
    description = "HTTP"
    from_port   = 80
    to_port     = 80
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }

  ingress {
    description = "HTTPS"
    from_port   = 443
    to_port     = 443
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }

  dynamic "ingress" {
    for_each = var.allowed_ssh_cidr != "" ? [1] : []
    content {
      description = "SSH restrito"
      from_port   = 22
      to_port     = 22
      protocol    = "tcp"
      cidr_blocks = [var.allowed_ssh_cidr]
    }
  }

  # Egress: total por default (comportamento atual); restrito opt-in via
  # var.restrict_egress após validar as integrações de saída do nó.
  dynamic "egress" {
    for_each = var.restrict_egress ? [] : [1]
    content {
      description = "saida total (default)"
      from_port   = 0
      to_port     = 0
      protocol    = "-1"
      cidr_blocks = ["0.0.0.0/0"]
    }
  }

  dynamic "egress" {
    for_each = var.restrict_egress ? {
      dns_udp = { port = 53, protocol = "udp", description = "DNS UDP" }
      dns_tcp = { port = 53, protocol = "tcp", description = "DNS TCP" }
      http    = { port = 80, protocol = "tcp", description = "HTTP (pacotes/ACME)" }
      https   = { port = 443, protocol = "tcp", description = "HTTPS (APIs/integracoes)" }
      ntp     = { port = 123, protocol = "udp", description = "NTP" }
      smtp    = { port = 587, protocol = "tcp", description = "SMTP submission" }
    } : {}
    content {
      description = egress.value.description
      from_port   = egress.value.port
      to_port     = egress.value.port
      protocol    = egress.value.protocol
      cidr_blocks = ["0.0.0.0/0"]
    }
  }

  tags = { Name = "${local.name}-app-sg" }
}

# --- IAM: role da instancia (SSM Session Manager + CloudWatch Agent) ---

data "aws_iam_policy_document" "ec2_assume" {
  # FIX-IAC-AWS-57: defaults explicitos do documento de policy — versao
  # vigente da linguagem IAM e efeito Allow de cada statement; trocar
  # para Deny ou versao antiga mudaria a policy sem teste reprovar.
  version = "2012-10-17"
  # FIX-IAC-AWS-63: ausencia explicita — documento so com os statements
  # abaixo, sem source/override (json/documents) nem policy_id proprio:
  # mesclar documento externo mudaria a policy sem teste reprovar.
  # Idem documentos de Flow Logs e do token de metricas. Ausencia
  # travada em teste.

  statement {
    effect  = "Allow"
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["ec2.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "app" {
  name               = "${local.name}-app-role"
  assume_role_policy = data.aws_iam_policy_document.ec2_assume.json
  # FIX-IAC-AWS-42: explícitos os defaults do provider — sessão de
  # 1h, path raiz e destroy sem detach forçado de policies.
  max_session_duration  = 3600
  path                  = "/"
  force_detach_policies = false
  # FIX-IAC-AWS-59: ausencia explicita — sem permissions_boundary (teto
  # de permissoes da role e decisao separada) e sem description;
  # idem roles do Backup e de Flow Logs. Ausencia travada em teste.
  # FIX-IAC-AWS-63: ausencia explicita — sem inline_policy: permissoes
  # so pelas policies gerenciadas anexadas abaixo; policy inline nova
  # ampliaria o acesso do no sem teste reprovar. Idem roles do Backup
  # e de Flow Logs. Ausencia travada em teste.
}

resource "aws_iam_role_policy_attachment" "app_ssm" {
  role       = aws_iam_role.app.name
  policy_arn = "arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore"
}

resource "aws_iam_role_policy_attachment" "app_cw_agent" {
  role       = aws_iam_role.app.name
  policy_arn = "arn:aws:iam::aws:policy/CloudWatchAgentServerPolicy"
}

resource "aws_iam_instance_profile" "app" {
  name = "${local.name}-app-profile"
  role = aws_iam_role.app.name
  path = "/" # default explícito (FIX-IAC-AWS-42)
}

# --- Instancia ---

data "aws_ami" "al2023" {
  most_recent = true
  owners      = ["amazon"]
  # FIX-IAC-AWS-57: default explicito — AMI depreciada nunca entra na
  # selecao (most_recent poderia trazer imagem retirada de uso).
  include_deprecated = false
  # FIX-IAC-AWS-63: ausencia explicita — selecao so por owners+filter
  # acima, sem executable_users, name_regex nem uefi_data: qualquer um
  # mudaria qual AMI entra sem teste reprovar. Ausencia travada em teste.

  filter {
    name   = "name"
    values = ["al2023-ami-2023.*-x86_64"]
  }

  filter {
    name   = "virtualization-type"
    values = ["hvm"]
  }
}

resource "aws_instance" "app" {
  ami                     = data.aws_ami.al2023.id
  instance_type           = var.instance_type
  subnet_id               = aws_subnet.public.id
  vpc_security_group_ids  = [aws_security_group.app.id]
  key_name                = var.key_name != "" ? var.key_name : null
  iam_instance_profile    = aws_iam_instance_profile.app.name
  disable_api_termination = var.ec2_termination_protection
  monitoring              = var.ec2_detailed_monitoring
  ebs_optimized           = true

  # Defaults implícitos tornados explícitos (FIX-IAC-AWS-40), valores
  # iguais aos vigentes: IP público segue a subnet pública (o EIP é o
  # endereço estável), source/dest check ligado (nó não é roteador/NAT),
  # stop pela API permitido e shutdown do SO para a instância (não
  # termina). Mudar qualquer um é decisão operacional separada.
  associate_public_ip_address = true
  # FIX-IAC-AWS-54: default explicito — nenhum endereco IPv6 na
  # instancia (subnet sem IPv6); atribuir IPv6 exporia o no num
  # canal nao revisado e e decisao operacional separada.
  ipv6_address_count = 0
  # FIX-IAC-AWS-55: defaults explicitos — sem IPv6 primario na
  # interface principal e sem IPs privados secundarios; atribuir
  # qualquer um mudaria o enderecamento do no sem teste reprovar.
  enable_primary_ipv6                  = false
  secondary_private_ips                = []
  source_dest_check                    = true
  disable_api_stop                     = false
  instance_initiated_shutdown_behavior = "stop"
  user_data_replace_on_change          = false
  # FIX-IAC-AWS-46: defaults explicitos restantes da EC2 — tenancy
  # compartilhada (dedicated/host e custo separado), sem hibernacao e
  # sem enclave Nitro; auto-recovery padrao da AWS. Ligar qualquer um
  # e decisao operacional separada.
  tenancy     = "default"
  hibernation = false
  # FIX-IAC-AWS-49: default explicito — sem recuperar senha de
  # administrador via API (instancia Linux acessada por SSM; ligar
  # expoe o dado de senha no state e e decisao operacional separada).
  get_password_data = false

  enclave_options {
    enabled = false
  }

  # FIX-IAC-AWS-51: defaults explicitos de DNS privado da instancia —
  # hostname pelo IP (ip-name, como nas subnets da FIX-IAC-AWS-45) e
  # sem registros A/AAAA de resource-name; trocar o tipo mudaria o
  # nome DNS interno do no sem teste reprovar.
  private_dns_name_options {
    hostname_type                        = "ip-name"
    enable_resource_name_dns_a_record    = false
    enable_resource_name_dns_aaaa_record = false
  }

  maintenance_options {
    auto_recovery = "default"
  }

  # FIX-IAC-AWS-52: default explicito — instancia pode usar reserva de
  # capacidade aberta que case com ela; "none" impediria o uso e e
  # decisao operacional separada.
  capacity_reservation_specification {
    capacity_reservation_preference = "open"
  }

  root_block_device {
    volume_size = var.root_volume_size_gb
    volume_type = "gp3"
    encrypted   = true
    # FIX-IAC-AWS-46: baseline gp3 explicito (3000 IOPS / 125 MiB/s sao
    # o piso incluso; subir qualquer um e custo separado).
    iops                  = 3000
    throughput            = 125
    delete_on_termination = true # default vigente, explícito (FIX-IAC-AWS-40)
  }

  metadata_options {
    http_tokens                 = "required" # IMDSv2 obrigatório
    http_endpoint               = "enabled"
    http_put_response_hop_limit = 1
    instance_metadata_tags      = "disabled" # tags não expostas via IMDS
    # FIX-IAC-AWS-50: default explicito — IMDS so via IPv4; habilitar o
    # endpoint IPv6 do metadata e decisao operacional separada.
    http_protocol_ipv6 = "disabled"
  }

  # Bootstrap mínimo de rascunho — alinhar com o docker-compose de produção
  # antes do primeiro apply real (ver docs/operations/DEPLOY_EC2.md).
  user_data = <<-EOT
    #!/bin/bash
    set -e
    dnf update -y
    dnf install -y docker
    systemctl enable --now docker
    usermod -aG docker ec2-user
  EOT

  # FIX-IAC-AWS-56: default explicito — nenhuma tag extra nos volumes
  # alem das default_tags do provider; etiquetar volume mudaria a
  # governanca/custo por tag sem teste reprovar.
  volume_tags = {}

  tags = {
    Name   = "${local.name}-app"
    Backup = "daily" # seleção do plano AWS Backup (backup.tf)
  }

  # FIX-IAC-AWS-63: ausencia explicita — instancia on-demand comum, sem
  # instance_market_options (spot pode ser interrompida e derrubar o
  # no), sem launch_template (config fora deste arquivo), sem
  # network_interface propria (interface primaria da subnet/SG acima),
  # sem ebs_block_device/ephemeral_block_device alem do volume raiz e
  # sem cpu_options (cores/threads padrao do tipo). Bloco ausente nao e
  # declaravel como = [] neste provider; ausencia travada em teste.

  lifecycle {
    ignore_changes = [ami]
  }
}

# EIP: IP público estável para DNS/deploy (sem EIP o IP muda a cada stop/start).
resource "aws_eip" "app" {
  domain = "vpc"
  # FIX-IAC-AWS-51: default explicito — endereco do pool publico da
  # Amazon (pool proprio/BYOIP e decisao operacional separada).
  public_ipv4_pool = "amazon"
  # FIX-IAC-AWS-53: default explicito — grupo de borda da propria
  # regiao (sem anuncio em outra regiao/local zone).
  network_border_group = var.aws_region
  # FIX-IAC-AWS-62: ausencia explicita — sem associate_with_private_ip
  # (EIP associado a instancia, nao a IP privado nomeado) e sem
  # customer_owned_ipv4_pool (sem pool proprio/BYOIP, idem pool amazon
  # acima); ausencia travada em teste.

  tags = { Name = "${local.name}-app-eip" }
}

resource "aws_eip_association" "app" {
  instance_id   = aws_instance.app.id
  allocation_id = aws_eip.app.id
  # FIX-IAC-AWS-52: default explicito — associacao nao rouba o EIP de
  # outra instancia/interface; permitir reassociacao e decisao separada.
  allow_reassociation = false
}
