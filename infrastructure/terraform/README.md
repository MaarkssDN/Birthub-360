# infrastructure/terraform — Fundação AWS de Produção (PEND-184 · RASCUNHO)

> **Status: RASCUNHO NÃO APLICADO.** Este diretório materializa a resposta de
> código ao PEND-184 ("IaC AWS inexistente — EC2 ad-hoc com IP+PEM hardcoded").
> Nenhum `terraform apply`/`plan` foi executado (sem credenciais cloud —
> dependência humana B2.7; Docker/CLI terraform indisponível no ambiente).
> Revisar com o Agente 00/Orquestrador antes de qualquer apply.

## Verdade de estado — DEC-004 × este rascunho (FIX-IAC-AWS, 15/12/2026)

- A conta AWS real da DEC-004 é **us-east-2, plano gratuito/créditos**, com
  Lambda, tabela DynamoDB e orçamento com alertas 10/50/90% criados
  **manualmente**; o e-mail de verificação dos alertas aguarda confirmação
  de Marcelo e deploy/Postgres de produção estão adiados.
- Este diretório descreve outra topologia ainda **não aplicada**:
  EC2 single-node pago em **sa-east-1** (default de `aws_region`), EBS, EIP,
  AWS Backup, S3 e CloudWatch. Ele **não** descreve, importa nem substitui
  os recursos manuais da DEC-004.
- `budgets.tf` codifica o orçamento mensal 10/50/90% de forma **opt-in**:
  só cria o recurso se `budget_limit_amount` e `alarm_email` forem definidos
  explicitamente. Com os defaults vazios, nenhum orçamento é criado e o
  SNS de alarmes nasce sem assinatura (alarmes mudos) — não confundir com
  os alertas manuais da DEC-004.
- Antes de qualquer `plan/apply`: Marcelo/HYPERION precisa decidir região,
  topologia e orçamento, com estimativa de custo. Produção segue NO-GO e
  orçamento incremental R$ 0,00 até essa decisão.

## O que este rascunho cobre

| Recurso | Arquivo | Lacuna do PEND-184 endereçada |
|---|---|---|
| Backend S3 + lock DynamoDB | `backend.tf` (pré-existente) | Estado remoto/versionado |
| Provider/região `sa-east-1` | `providers.tf`, `versions.tf` | IaC versionada |
| VPC + subnet pública + IGW | `network.tf` | Rede definida em código |
| Security groups (80/443 público; SSH só com `allowed_ssh_cidr`) | `compute.tf` | Exposição mínima; SSH preferencial via SSM |
| EC2 single-node AL2023 + EBS gp3 criptografado + IMDSv2 | `compute.tf` | Substitui o "EC2 ad-hoc" |
| EIP (IP estável p/ DNS e `BIRTHHUB_EC2_HOST`) | `compute.tf` | Deploy reproduzível |
| IAM role (SSM Session Manager + CloudWatch Agent) | `compute.tf` | Acesso sem chave PEM estática |
| S3 backups (versioning, AES256, public access block, lifecycle) | `storage.tf` | Destino off-box p/ dumps/snapshots |
| AWS Backup diário EC2/EBS, retenção 30d | `backup.tf` | "Backup prod sem agendamento" |
| SNS + alarmes CloudWatch (status check, CPU) | `observability.tf` | "Observabilidade zero em prod" (nível infra) |
| CloudWatch Agent scrape `/metrics` (app+worker) → namespace `BirthHub360/App` + alarmes de app (worker down, Redis bullmq, pool pg) | `app-metrics.tf` | "Observabilidade zero em prod" (nível aplicação) — PEND-184/Agente 95 |

## O que este rascunho NÃO cobre (handoffs)

- **Dump lógico do banco** (`pg_dump` agendado → S3): Agente 19-Bruno
  (`scripts/backup/**`). O backup EBS do AWS Backup é crash-consistent;
  dump lógico é necessário para restore granular e RPO < 24h.
- **Métricas/alertas de aplicação** (`/metrics`, filas BullMQ, sync
  Bitrix): Agente 95-Íon — rascunho entregue em `app-metrics.tf`
  (`app_metrics_enabled=false` por default; exige `EXPOSE_METRICS=true` +
  `PLATFORM_OPERATOR_TOKEN` na app/worker e, idealmente, worker dedicado no
  mesmo nó para o alarme `AppWorkerDown` não dar falso positivo). Alertas
  baseados em rate/razão (5xx%, Bitrix, IA budget) seguem só em
  `infrastructure/observability/alert.rules.yml` (Prometheus) — CloudWatch
  não porta essas regras; ver limitações no cabeçalho de `app-metrics.tf`.
- **Qdrant/MinIO snapshots agendados**: vivem no disco do nó EC2 (cobertos
  pelo AWS Backup); snapshot lógico para o bucket S3 é decisão do 19/95.
- **Helm/K8s**: `charts/**` e `infrastructure/k8s/**` são do Agente 92-Kora —
  este rascunho assume a topologia real atual (EC2 single-node + Docker
  Compose), não Kubernetes.
- **`docker-compose*.yml`, `Dockerfile`**: Agente 93-Max.
- **`deploy-ec2.*`/`deploy-aws.ps1` (raiz)**: saneados nesta missão
  (PEND-184: IP+PEM hardcoded → variáveis `BIRTHHUB_EC2_HOST` /
  `BIRTHHUB_SSH_KEY` / `BIRTHHUB_EC2_USER`, fail-closed, `StrictHostKeyChecking=accept-new`).
  Ownership formal não consta na MATRIZ_PROPRIEDADE — correção tratada como
  achado explícito do PEND; rever se o coordenador quiser reassinatura.
- **`fly.toml`, `Caddyfile.oci`, `setup_docker.sh`, `setup-nginx-ssl.sh`,
  `fix-docker-https.sh`**: configs legadas de outras plataformas (Fly.io,
  Oracle Cloud, Oracle Linux c/ credenciais de outro projeto). Candidatas a
  arquivamento — decisão humana, ver relatório da missão.

## Pré-requisitos antes de um apply futuro (dependência humana)

1. Credenciais AWS com permissão de provisionamento (hoje ausentes — B2.7).
2. Bootstrap do backend: criar `birthhub360-terraform-state` (S3,
   versioning+encrypt+public access block) e `birthhub360-terraform-locks`
   (DynamoDB, pk `LockID`) **manualmente ou via CLI**, antes do primeiro
   `init` — o backend não pode criar a si mesmo.
3. `terraform init && terraform plan` em ambiente com credenciais;
   revisar o plan com o Orquestrador antes de `apply`.
4. Após apply: anotar o EIP em `output.app_eip` e exportar
   `BIRTHHUB_EC2_HOST=<eip>` para os scripts de deploy.
5. Confirmar `alarm_email` para receber os alarmes SNS (exige confirmação
   do link de e-mail da AWS).

## Notas de segurança do rascunho

- IMDSv2 obrigatório (`http_tokens = "required"`).
- Volume raiz criptografado.
- Nenhum segredo em código: `key_name`/`allowed_ssh_cidr`/`alarm_email`
  são variáveis (use `terraform.tfvars` local — ignorado pelo git).
- SSH público fica desligado por default (SSM Session Manager é o caminho).
