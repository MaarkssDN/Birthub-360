# ADR-018: Estratégia Evolutiva de Infraestrutura Cloud — EC2 vs. ECS/Fargate vs. EKS (Lançamento, Escala e Disaster Recovery)

- **Status:** PROPOSTO PARA ACEITE (Frente I — Arquitetura de Infraestrutura, FinOps e DR)
- **Data:** 2026-11-29
- **Autores:** Squad 90 (Infraestrutura, SRE & SecOps) / Frente I
- **Relacionados:**
  - [ADR-009: Manutenção do Modelo Local-First e Estratégia de Transição para Nuvem Soberana](../architecture/ADR-009-LOCAL-FIRST-OU-AWS.md)
  - [ADR-010: Credenciais de integração em `Setting.value` cifradas por campo](./ADR-010-integration-settings-at-rest.md)
  - [ADR-011: Decisão formal sobre a stack Kubernetes / Helm / ArgoCD](./ADR-011-k8s-helm-argocd-decisao.md)
  - `docs/operations/PRODUCTION_ARCHITECTURE.md` & `docs/operations/DEPLOY_EC2.md`
  - `docs/deploy/README.md` & `docs/deploy/db-owner-role-separation.md`
  - `charts/birthhub-360/` & `infrastructure/terraform/backend.tf`

---

## 1. Contexto e Estado Atual Auditado

O Birth Hub 360° é um CRM B2B multi-tenant com IA generativa, mensageria omnichannel (WhatsApp, e-mail, voz/SIP), prospecção, filas BullMQ e isolamento estrito por organização (`organizationId` / `tenantId`) com PostgreSQL Row-Level Security (RLS).

A auditoria técnica do estado atual do repositório e do ambiente em execução revelou os seguintes fatos:

1. **Ambiente Canônico e Produção Atual:**
   - Desenvolvimento canônico **Local-First** via `docker-compose.yml` + `docker-compose.postgres-local.yml` (opt-in) + `docker-compose.opensource.yml` (observabilidade).
   - Produção inicial operando em instância **AWS EC2** (`3.143.251.44`, container `birthhub-app` na porta `3024`) via deploy manual (`deploy-ec2.sh`, `deploy-ec2.ps1`, `deploy-aws.ps1`), conforme `docs/operations/DEPLOY_EC2.md`.
2. **Ativos de Infraestrutura Existentes:**
   - **`Dockerfile`**: build multi-stage em `node:22-slim`, execução non-root (`USER node`, UID 1000), bundles `dist/server.cjs` e `dist/worker.cjs`, reinstalação pinada da CLI do Prisma e `HEALTHCHECK` nativo em `/health/live`.
   - **`charts/birthhub-360/`**: chart Helm v0.2.0 **mantido ativo-não-deployado** pelo **ADR-011** (Opção C), já corrigido com separação `component: web` vs `component: worker`, Argo `Rollout` blue-green, `migration-job.yaml` (`pre-install,pre-upgrade`), `pdb.yaml`, `hpa.yaml` e `securityContext` non-root.
   - **`infrastructure/terraform/backend.tf`**: backend remoto S3 (`birthhub360-terraform-state`) + DynamoDB lock (`birthhub360-terraform-locks`) em `sa-east-1`, porém **sem módulos `.tf` de rede/compute/banco implementados**.
   - **`.github/workflows/deploy-aws.yml.disabled`**: esqueleto arquivado de pipeline ECS/ECR/S3/CloudFront (nunca ativado por ausência de `AWS_ROLE_TO_ASSUME`).
   - **`.github/workflows/production.yaml` e `cd-homolog.yml`**: pipelines `workflow_dispatch` com gate **NO CI PASS = NO DEPLOY**, geração de SBOM CycloneDX e scan bloqueante Trivy antes de push para `ghcr.io/maarkss1/birthub-360`.
3. **Gaps Críticos Identificados para Produção Comercial:**
   - **Backup automático ausente em produção:** `docs/operations/PRODUCTION_ARCHITECTURE.md` §4 registra que `backup-production.yml` foi removido (PR #181) e **não existe backup automático ativo na EC2**.
   - **Segurança de Docker Daemon:** `infrastructure/security/DOCKER-REMOTE-DAEMON.md` registra exposição da porta `:2375` sem autenticação no host de desenvolvimento (mitigação pendente).
   - **Persistência Redis padrão:** `docker-compose.yml` sobe `redis:7-alpine` sem `--appendonly yes` (confirmado em runtime: `appendonly = no`, snapshot RDB apenas 3600/300/60s).
   - **Alertas sem receptor ativo:** `infrastructure/observability/alertmanager.yml` depende de `SLACK_WEBHOOK_URL` externo e a stack de observabilidade roda apenas localmente (`npm run infra:up`).
   - **Paridade de deploy:** `deploy-ec2.ps1` não replica as travas fail-closed (`prisma migrate deploy` pré-restart + `/health/ready` + `DEPLOY_VERSION`) do `deploy-ec2.sh`.

---

## 2. Decisão Arquitetural

Adota-se uma **estratégia evolutiva em 3 estágios** alinhada aos princípios **P2 (Simplicidade primeiro)** e **FinOps zero-waste (ADR-009)**, com **EC2 hardened como direcionamento prioritário para o lançamento inicial**, **ECS/Fargate como estágio intermediário gerenciado**, e **preservação integral de `charts/birthhub-360/` para evolução futura em EKS**:

1. **Estágio 1 — Lançamento Inicial (Prioritário / Curto Prazo): AWS EC2 Hardened**
   - Mantém a simplicidade operacional e previsibilidade de custo da topologia Docker Compose em EC2 na região **`sa-east-1` (São Paulo)** (soberania LGPD e menor latência VoIP/WebSocket no Brasil), remediando obrigatoriamente os gaps de **TLS/LB**, **backup criptografado off-site (S3 + KMS)**, **worker dedicado (`worker.ts`)**, **Redis AOF**, **IaC Terraform** e **observabilidade com alertas ativos**.
2. **Estágio 2 — Escala Intermediária (Médio Prazo): Amazon ECS on Fargate + RDS + ElastiCache**
   - Remove o ponto único de falha (SPOF) do host EC2 e a gestão manual de sistema operacional/banco, migrando Web (`server.ts`) e Worker (`worker.ts`) para tasks **Fargate** stateless em múltiplas AZs, apoiados por **RDS PostgreSQL Multi-AZ**, **ElastiCache Redis Multi-AZ**, **Amazon S3**, **ALB** e **AWS Secrets Manager**.
3. **Estágio 3 — Escala Enterprise / BYOC (Longo Prazo): Amazon EKS + Helm (`charts/birthhub-360/`) + Argo Rollouts**
   - Ativa o investimento já consolidado em `charts/birthhub-360/` (preservado conforme **ADR-011**) apenas quando os critérios objetivos de tráfego, compliance enterprise, multi-squad ou portabilidade Kubernetes justificarem o custo fixo e a sobrecarga operacional de um control plane K8s.

### Diagrama de Arquitetura e Caminho Evolutivo

```mermaid
flowchart TB
  subgraph S1["Estágio 1 — Lançamento Inicial: AWS EC2 Hardened (sa-east-1)"]
    U1["Clientes / Webhooks / SIP"] -->|"HTTPS TLS 1.3"| ALB1["ALB ou Caddy/Nginx + WAF"]
    ALB1 -->|"HTTP :3024 / WS"| WEB1["Container Web (server.ts)"]
    WEB1 -->|"SQL (prospector_app / RLS)"| PG1["PostgreSQL 17 + pgvector (EBS gp3)"]
    WEB1 -->|"BullMQ / Rate Limit"| RD1["Redis 7 (AOF + RDB)"]
    WRK1["Container Worker (worker.ts)"] --> PG1
    WRK1 --> RD1
    WEB1 -->|"S3 API"| S3_1["Amazon S3 (Assets + Backups AES-256/KMS)"]
    BK1["Cron/Systemd backup-encrypted.sh"] -->|"Cifra + Upload"| S3_1
  end

  subgraph S2["Estágio 2 — Intermediário: Amazon ECS on Fargate Multi-AZ"]
    U2["Clientes / Webhooks"] -->|"HTTPS + ACM"| ALB2["AWS ALB (AZ-a / AZ-b)"]
    ALB2 --> ECS_W["ECS Fargate Service: Web (2..N tasks)"]
    ECS_K["ECS Fargate Service: Worker (2..N tasks)"] --> RDS2["RDS PostgreSQL 17 Multi-AZ + PITR"]
    ECS_W --> RDS2
    ECS_W --> ELC2["ElastiCache Redis 7 Multi-AZ"]
    ECS_K --> ELC2
    ECS_W --> S3_2["Amazon S3 (SSE-KMS) + Secrets Manager"]
    ECS_K --> S3_2
  end

  subgraph S3["Estágio 3 — Futuro: Amazon EKS + charts/birthhub-360"]
    U3["Clientes / Enterprise"] -->|"HTTPS + ACM"| INGR["AWS Load Balancer Controller / Ingress NGINX"]
    INGR --> ROLL["Argo Rollouts (Blue-Green Web HPA 2..10)"]
    EKS_K["Worker Deployment + KEDA/HPA"] --> RDS3["RDS PostgreSQL Multi-AZ + Cross-Region Replica"]
    ROLL --> RDS3
    ROLL --> ELC3["ElastiCache Redis Cluster"]
    EKS_K --> ELC3
    ESO["External Secrets + IRSA"] --> ROLL
    MIG["Helm pre-upgrade Hook: migration-job.yaml"] --> RDS3
  end

  S1 -->|"Gatilhos Sec. 7 atingidos"| S2
  S2 -->|"Gatilhos Sec. 7 atingidos"| S3
```

---

## 3. Matriz Completa dos 20 Requisitos Arquiteturais

| # | Requisito | Estágio 1: AWS EC2 Hardened (Prioritário) | Estágio 2: Amazon ECS / Fargate (Intermediário) | Estágio 3: Amazon EKS (`charts/birthhub-360/`) (Futuro) |
|---|---|---|---|---|
| **01** | **Containerização** | `Dockerfile` multi-stage (`node:22-slim`, `USER node`), compose com `birthhub-app` (`ENABLE_EMBEDDED_WORKERS=false`) e `birthhub-worker` (`start:worker`) via imagens imutáveis do GHCR/ECR (substituindo `scp` de `dist/`). | Mesmo `Dockerfile` publicado no Amazon ECR (via `production.yaml` + OIDC), Task Definitions separadas para `web` (`:3024`) e `worker` (`:3006`). | Mesmo `Dockerfile` com `charts/birthhub-360/templates/rollout.yaml` (`web`) e `worker-deployment.yaml` (`worker`). |
| **02** | **IaC** | Terraform em `infrastructure/terraform/` usando `backend.tf` (S3 + DynamoDB) para VPC, Security Groups, EC2, EBS, EIP, S3 buckets, KMS e IAM Instance Profile. | Terraform modularizando ECS Cluster, Task Definitions, Services, ALB, RDS, ElastiCache, NAT, ECR e IAM Roles. | Terraform para EKS, VPC, Node Groups/Karpenter, RDS, ElastiCache + Helm (`charts/birthhub-360/`) + ArgoCD. |
| **03** | **PostgreSQL** | `pgvector/pgvector:pg17` em EBS `gp3` criptografado (KMS) com `shm_size: 1gb`, roles `prospector_migrator` + `prospector_app` e RLS obrigatório (`assertDbRoleIsLeastPrivilege`). Opcional: RDS Single-AZ na transição. | **Amazon RDS for PostgreSQL 16/17 Multi-AZ** com extensão `vector` e `pg_trgm`, Parameter Group com `rds.force_ssl=1`, KMS encryption e PITR. | **Amazon RDS for PostgreSQL 17 Multi-AZ** + Read Replica (analytics/relatórios e DR cross-region) + RDS Proxy opcional para alta concorrência. |
| **04** | **Redis** | `redis:7.4.12-alpine` com `--requirepass` e **`--appendonly yes --appendfsync everysec`** + snapshot RDB em EBS (corrige perda em restart do default atual). | **Amazon ElastiCache for Redis 7 Multi-AZ** (Replication Group com Automatic Failover, Encryption at-rest/in-transit e AUTH token). | **Amazon ElastiCache for Redis 7 Multi-AZ** (ou Cluster Mode para sharding de filas/rate-limit em alta escala). |
| **05** | **S3 / Object Storage** | **Amazon S3** diretamente via `src/lib/storage/index.ts` (`STORAGE_*`) com Bucket Versioning, SSE-KMS e Block Public Access — eliminando SPOF de MinIO em disco local para dados de clientes/áudio. | **Amazon S3** nativo via IAM Task Role (sem `ACCESS_KEY` estática quando migrado para SDK default credential chain, ou credencial rotacionada). | **Amazon S3** via **IRSA** (IAM Roles for Service Accounts) com política restrita por prefixo/bucket. |
| **06** | **Load Balancer** | **AWS ALB** (preferido para WAF + ACM + healthcheck `/health/ready`) ou Caddy/Nginx local com rate limit de borda e suporte a WebSocket/Socket.io (`/socket.io/`). | **AWS ALB** Multi-AZ com Target Group `ip` apontando para Fargate `:3024`, sticky sessions (se necessário p/ WS fallback) e idle timeout ajustado para SSE/VoIP. | **AWS Load Balancer Controller** + Ingress NGINX (`charts/birthhub-360/templates/ingress.yaml`, `limit-rps: 30`, `limit-connections: 20`). |
| **07** | **TLS** | **AWS ACM** no ALB (TLS 1.3 `ELBSecurityPolicy-TLS13-1-2-2021-06`) ou Let's Encrypt automático no Caddy; `SECURE_COOKIES=true`, HSTS, `sslmode=require` no Postgres. | **AWS ACM** no ALB + TLS obrigatório para RDS (`sslmode=require`) e ElastiCache (`rediss://`). | **AWS ACM** no Ingress + cert-manager para mTLS interno / service mesh opcional. |
| **08** | **Secrets** | Migrar de `.env` manual para **AWS Secrets Manager / SSM Parameter Store** injetado no boot via script de systemd/IAM Role (sem chaves em Git nem texto puro). | **AWS Secrets Manager** referenciado nativamente via `secrets[].valueFrom` na ECS Task Definition (`ECS Task Execution Role`). | **External Secrets Operator (ESO)** sincronizando Secrets Manager para K8s Secrets (`charts/.../values.yaml` mantém `secrets:` vazio). |
| **09** | **Monitoramento** | `EXPOSE_METRICS=true`, Prometheus + Grafana (`infrastructure/observability/`) protegendo `/metrics` com `PLATFORM_OPERATOR_TOKEN`; métricas `pg_pool_*`, `redis_connection_up`, `bullmq_queue_*`, `http_server_duration_milliseconds`. | **Amazon Managed Service for Prometheus (AMP)** ou Prometheus/Grafana em ECS + CloudWatch Container Insights + Sentry (`SENTRY_DSN`). | Prometheus Operator / AMP + kube-state-metrics (habilita também `MigrationJobFailed` em `alert.rules.yml`) + Grafana + OpenTelemetry Collector. |
| **10** | **Logs** | Pino JSON com redact estrito + Grafana Loki (`loki.yml`) ou CloudWatch Logs Agent; retenção configurável (30–90 dias) sem PII em claro. | Driver `awslogs` / AWS FireLens (Fluent Bit) enviando JSON estruturado do Web e Worker para CloudWatch Logs / Loki. | Fluent Bit DaemonSet enviando stdout JSON dos pods para CloudWatch Logs / Loki + correlação `traceId` via Tempo. |
| **11** | **Alertas** | `infrastructure/observability/alert.rules.yml` + **Alertmanager configurado com webhook Slack/SNS/PagerDuty real** + alarme CloudWatch StatusCheckFailed da EC2. | Alertas CloudWatch / AMP + SNS → Slack/PagerDuty para 5xx, CPU/Memória, `QueueBacklogHigh`, `DbPoolSaturated`, `RedisConnectionDown`, `AIBudgetOverrun`. | Prometheus Alertmanager + kube-state-metrics (`MigrationJobFailed`, `PodCrashLooping`, `NodeNotReady`) + PagerDuty/Slack. |
| **12** | **Backups** | `scripts/db/backup-encrypted.sh` agendado (cron/systemd timer diário ou 6/6h) com `AES-256-CBC PBKDF2` + `aws s3 cp` com SSE-KMS + S3 Lifecycle + Object Lock + snapshot diário de EBS + `restore-test.sh` semanal automatizado. | **RDS Automated Backups** (retenção 35 dias) + PITR contínuo (5 min) + **AWS Backup** para snapshots imutáveis + S3 Versioning em buckets. | Igual ao ECS: RDS PITR + AWS Backup Vault Lock + Velero opcional para estado do cluster (GitOps ArgoCD reconstrói manifests). |
| **13** | **Disaster Recovery (DR)** | Backup S3 replicado cross-region (`sa-east-1` → `us-east-1` ou outra conta isolada), AMI golden image via Packer/Terraform, runbook `restore-test.sh`. | Multi-AZ automático (failover RDS < 60–120s, tasks Fargate em 2 AZs) + cópia automática de snapshot RDS cross-region (`us-east-1`). | Multi-AZ nodes + RDS Cross-Region Read Replica promotável + GitOps ArgoCD para reconstrução de cluster em região secundária. |
| **14** | **Ambientes Segregados** | Instâncias EC2, bancos, buckets S3 e secrets **100% separados** (`homolog` vs `prod`); zero compartilhamento de `DATABASE_URL` ou `BETTER_AUTH_SECRET`. | Clusters/Services ECS, RDS e VPCs separados por ambiente (`birthhub-homolog`, `birthhub-prod`), preferencialmente em contas AWS distintas via AWS Organizations. | Namespaces/Clusters separados (`homolog` / `production`) conforme `charts/birthhub-360` e contas AWS separadas para produção. |
| **15** | **Healthchecks** | ALB/Docker `HEALTHCHECK` em `/health/ready` (`SELECT 1` + `redis.ping()`) para Web `:3024` e `/health/ready` para Worker `:3006`; `/health/live` para liveness e `/health/version` para auditoria de SHA. | ALB Target Group healthcheck em `/health/ready` (intervalo 15s, healthy 2, unhealthy 3) + ECS container healthCheck em `/health/live`. | `startupProbe` (`/health/live`), `livenessProbe` (`/health/live`) e `readinessProbe` (`/health/ready`) já definidos em `rollout.yaml` e `worker-deployment.yaml`. |
| **16** | **Migrations** | Execução **fail-closed antes do restart** (`prospector_migrator` via `DIRECT_URL`, nunca `prospector_app`), conforme `deploy-ec2.sh` e `docs/deploy/db-owner-role-separation.md`. | **ECS RunTask efêmero** executando `npx prisma migrate deploy` (via `DIRECT_URL` de `prospector_migrator`) como gate bloqueante no CI/CD **antes** do `aws ecs update-service`. | `charts/birthhub-360/templates/migration-job.yaml` (Helm hook `pre-install,pre-upgrade`, `backoffLimit: 0`, `activeDeadlineSeconds: 300`) com `DIRECT_URL`. |
| **17** | **Rollback** | Reversão rápida para tag de imagem/release anterior (`DEPLOY_VERSION` + `rollback-drill.sh`); migrations seguem `MIGRATION_ROLLBACK.md` (aditiva vs destrutiva — código não desfaz schema). | **ECS Deployment Circuit Breaker** com rollback automático se `/health/ready` falhar; rollback manual para revisão anterior da Task Definition. | **Argo Rollouts Blue-Green** (`rollout.yaml` + `service-preview.yaml`) com pausa/abort automático + `helm rollback` se probes falharem. |
| **18** | **Escalabilidade** | Vertical (`t3.large` → `c6i.xlarge` → `m6i.2xlarge`) + desacoplamento do worker/observabilidade para nó dedicado + `PgBouncer` quando conexões > 80. | Horizontal automática: Fargate Web por CPU/ALB RequestCountPerTarget; Worker por métrica customizada de profundidade BullMQ (`bullmq_queue_waiting_jobs`). | HPA v2 Web (`2..10` pods em `hpa.yaml`), Worker HPA/KEDA por fila Prometheus (`worker-hpa.yaml`), PDB (`minAvailable: 1`) e Cluster Autoscaler/Karpenter. |
| **19** | **Rede** | VPC `sa-east-1` (`10.10.0.0/16`): subnet pública apenas para ALB/Bastion/SSM, EC2 em subnet privada (acesso via **AWS SSM Session Manager**, fechando SSH `:22` público e **fechando Docker `:2375`**); SG restrito. | VPC Multi-AZ (`10.20.0.0/16`): subnets públicas (ALB + NAT Gateways), subnets privadas app (ECS Web/Worker), subnets privadas isoladas (RDS + ElastiCache) + VPC Endpoints (S3, ECR, Secrets Manager). | VPC Multi-AZ dedicada (`10.30.0.0/16`) com pod networking (AWS VPC CNI), NetworkPolicies K8s, subnets isoladas de dados e VPC Endpoints completos. |
| **20** | **Menor Privilégio** | IAM Instance Profile restrito (S3 prefix + Secrets Manager read + SSM); container `USER node` + `no-new-privileges:true`; Postgres com `prospector_app` (`NOSUPERUSER`, `NOBYPASSRLS`, sem `DELETE` em `Organization`). | IAM separado em **Task Execution Role** (pull ECR/ler secrets) vs **Task Role** (S3 bucket específico); sem chaves AWS estáticas; `prospector_app` em runtime, `prospector_migrator` só no RunTask de migration. | **IRSA** granular por ServiceAccount (`web` vs `worker` vs `migration-job`); Pod `securityContext` (`runAsNonRoot: true`, `drop: [ALL]`, `allowPrivilegeEscalation: false`); RBAC K8s mínimo. |

---

## 4. Dimensionamento Inicial e Estimativa de Custos Mensais (FinOps)

**Premissas de Referência:**
- **Região primária:** `sa-east-1` (São Paulo — recomendada pela LGPD e latência de voz/WebSockets no Brasil; custos em `sa-east-1` são tipicamente ~25–35% maiores que `us-east-1`).
- **Taxa de câmbio referencial:** US$ 1,00 ≈ R$ 5,80 (apenas referência gerencial).
- **IA / LLMs:** Para o lançamento inicial, recomenda-se rotear inferência via API externa (Groq/OpenAI/Anthropic) através do `litellm`, evitando o custo de instâncias GPU dedicada (`g4dn.xlarge` ≈ +US$ 380–520/mês) para Ollama até haver volume que justifique modelo self-hosted.
- **Zero provisionamento:** Valores estimados com base em tabelas públicas On-Demand AWS para planejamento — nenhum recurso foi provisionado.

### 4.1 Estágio 1 — EC2 Hardened (Lançamento Inicial Recomendado)

| Perfil | Topologia | Recursos Dimensionados | Custo Estimado (`sa-east-1`) | Custo Estimado (`us-east-1`) |
|---|---|---|---|---|
| **1A — Single-Node Hardened (MVP / até ~30 tenants)** | 1 EC2 + S3 + ALB + Secrets | `1x c6i.large` ou `t3.large` (2 vCPU, 8 GB RAM) + `100 GB EBS gp3` + `ALB` + `S3 100 GB` (assets + backups) + `Secrets Manager (5 segredos)` + `CloudWatch básico` | **US$ 105 – 145/mês** (~R$ 610 – 840) | **US$ 80 – 115/mês** (~R$ 465 – 665) |
| **1B — EC2 + RDS Single-AZ (Produção Comercial Inicial)** | EC2 (Web+Worker+Redis) + RDS gerenciado | `1x t3.medium` (2 vCPU, 4 GB RAM) + `RDS db.t4g.small` (2 vCPU, 2 GB, 50 GB gp3) + `ALB` + `S3 150 GB` + `Secrets Manager` | **US$ 155 – 215/mês** (~R$ 900 – 1.245) | **US$ 120 – 170/mês** (~R$ 695 – 985) |

*Nota FinOps:* Se na Fase 1A o tráfego inicial usar Caddy na própria EC2 com Elastic IP (sem ALB dedicado até entrada de WAF/Multi-target), o custo cai ~US$ 22–26/mês (~US$ 85–120/mês total), mas o ALB é recomendado assim que houver webhooks críticos externos ou necessidade de AWS WAF.

### 4.2 Estágio 2 — Amazon ECS on Fargate (Intermediário / Multi-AZ)

| Componente | Dimensionamento Inicial Multi-AZ | Custo Estimado `sa-east-1` (USD/mês) |
|---|---|---|
| **ECS Fargate — Web (`server.ts`)** | 2 tasks × 0.5 vCPU / 1 GB RAM (24×7) | ~US$ 42 – 48 |
| **ECS Fargate — Worker (`worker.ts`)** | 2 tasks × 0.5 vCPU / 2 GB RAM (24×7) | ~US$ 49 – 56 |
| **Application Load Balancer (ALB)** | 1 ALB + ~10 LCU | ~US$ 30 – 38 |
| **Amazon RDS PostgreSQL Multi-AZ** | `db.t4g.medium` Multi-AZ (2 vCPU, 4 GB) + 100 GB gp3 + backups | ~US$ 135 – 155 |
| **Amazon ElastiCache Redis Multi-AZ** | 2 nós `cache.t4g.micro` (ou `small`) | ~US$ 35 – 65 |
| **VPC NAT Gateway (2 AZs) + Tráfego** | 2 NAT Gateways + 100 GB egresso/processamento | ~US$ 85 – 105 |
| **S3 + ECR + Secrets Manager + CloudWatch** | 200 GB S3, imagens ECR, logs JSON, 10 secrets | ~US$ 25 – 40 |
| **Total Estimado ECS/Fargate Multi-AZ** | **Alta Disponibilidade Gerenciada** | **US$ 400 – 507/mês** (~R$ 2.320 – 2.940) *(ou ~US$ 310–390 em `us-east-1`)* |

### 4.3 Estágio 3 — Amazon EKS + Helm `charts/birthhub-360/` (Futuro Enterprise)

| Componente | Dimensionamento Inicial Cluster Multi-AZ | Custo Estimado `sa-east-1` (USD/mês) |
|---|---|---|
| **EKS Control Plane** | 1 cluster gerenciado (taxa fixa AWS) | US$ 73 |
| **Worker Nodes EC2 (Multi-AZ)** | `3x m6i.large` (2 vCPU, 8 GB cada = 6 vCPU / 24 GB total) | ~US$ 250 – 295 |
| **RDS PostgreSQL Multi-AZ + Read Replica** | `db.m6g.large` Multi-AZ + 1 replica + 200 GB gp3 | ~US$ 380 – 450 |
| **ElastiCache Redis Multi-AZ** | `cache.r6g.large` (2 nós) | ~US$ 185 – 220 |
| **ALB/NLB + NAT Gateways (2 AZs) + EBS** | Balanceadores Ingress, NATs, PVCs de observabilidade | ~US$ 110 – 145 |
| **Observabilidade (AMP/Loki/S3) + KMS + ESO** | Métricas K8s, logs, S3 backups, secrets | ~US$ 60 – 95 |
| **Total Estimado EKS Enterprise** | **Orquestração K8s Completa** | **US$ 1.058 – 1.278/mês** (~R$ 6.135 – 7.410) *(ou ~US$ 820–990 em `us-east-1`)* |

### Comparativo Consolidado

| Dimensão | EC2 Hardened (Estágio 1) | ECS/Fargate (Estágio 2) | EKS + Helm (Estágio 3) |
|---|---|---|---|
| **Custo mensal (`sa-east-1`)** | **US$ 105 – 215/mês** | **US$ 400 – 507/mês** | **US$ 1.058 – 1.278/mês** |
| **Complexidade operacional** | Baixa (Docker Compose / SSH-SSM) | Média (Terraform + ECS/RDS) | Alta (K8s, CNI, upgrades, Argo Rollouts) |
| **Disponibilidade esperada (SLA)** | ~99,0% – 99,5% (Single-AZ) | ~99,9% (Multi-AZ automático) | ~99,95%+ (Multi-AZ + PDB + Blue-Green) |
| **Alinhamento ao momento atual** | **Prioritário (v1.0 Launch)** | **Próximo degrau natural** | **Preservado em `charts/` para futuro** |

---

## 5. RTO, RPO e Resultados Reais do Drill Isolado

### 5.1 Metas de Continuidade por Estágio

| Cenário / Estágio | RPO Alvo | RTO Alvo | Mecanismo Principal |
|---|---|---|---|
| **Estado atual observado (pré-remediação)** | **Sem garantia automática** (sem cron de backup em prod; Redis sem AOF) | Manual (reconstrução ad-hoc) | Gap crítico mapeado em `PRODUCTION_ARCHITECTURE.md` §4 |
| **Estágio 1 — EC2 Hardened (após automação)** | **≤ 1h – 6h** (dump cifrado p/ S3; ou ≤ 5 min se RDS Single-AZ PITR) | **≤ 15 min** (900s, alvo `run-backup-restore-drill.ts`) | `backup-encrypted.sh` + S3 KMS + `restore-test.sh` + Redis AOF `everysec` |
| **Estágio 2 — ECS/Fargate + RDS Multi-AZ** | **≤ 5 min** (RDS PITR) / **< 60s** (Multi-AZ failover) | **≤ 5 min** (failover automático RDS/ECS) / **≤ 15 min** (restore cross-region) | RDS Multi-AZ + PITR + ECS Circuit Breaker |
| **Estágio 3 — EKS + RDS Multi-AZ + Replica** | **≤ 1 min – 5 min** | **≤ 2–5 min** (Blue-Green / Pod drain / Replica promote) | Argo Rollouts + PDB + Multi-AZ + Cross-Region Replica |

### 5.2 Evidências do Drill Isolado Local (PostgreSQL 17.12 + Redis 7.4.12)

Execução realizada em ambiente **100% isolado** com dados sintéticos/anonimizados (zero restauração sobre `prospectordb` / `prospectordb_test` / `onda020_test` e zero alteração em `birthhub_redis` `:6379`):

- **Backup Criptografado (`scripts/db/backup-encrypted.sh`):**
  - `--verify-crypto`: **PASS** (`exit 0`, round-trip AES-256-CBC PBKDF2 validado).
  - Dump + `gzip` + `openssl enc -aes-256-cbc -pbkdf2` (`birthhub_dr_src_tmp`, 169 tabelas, 160 migrations, dados sintéticos multi-tenant): **`2.055 ms` (~2,06s)**, artefato `79.504 bytes` (`77,64 KB`), SHA-256 `893191b76773339ed98f984fc5a6226620457bcdca13b93b5dd1d06e08336d39`.
- **Restore & Failover (`scripts/db/restore-test.sh` e `scripts/ops/dr-simulation.sh`):**
  - Host Windows sem `psql` no `PATH`: `exit 2` (`status: "not_executable"`, `stage: "preflight"`), comprovando comportamento fail-closed.
  - Em instância isolada PG 17.12 (`/dev/shm/pg_dr_iso`, `:55432`): `restore-test.sh` **PASS** em **`2.112 ms`** (`restore_seconds: 2`, `tables_in_public: 169`, `prisma_migrations_applied: 160`).
  - `dr-simulation.sh` (com `DR_FAILOVER_CMD`): **RPO = `10s`** (alvo ≤ `86.400s`), **RTO = `2s`** (alvo ≤ `900s`), `exit 0`.
- **Validação Integral Pós-Restore (`birthhub_dr_drill_tmp` em `:55432`):**
  - **RTO medido end-to-end:** `25 ms` (decrypt/gunzip) + `93 ms` (`CREATE DATABASE`) + `1.923 ms` (`psql -v ON_ERROR_STOP=1`) = **`2.041 ms` (~2,04s)**; **RPO medido:** **`15s`**.
  - **Migrations, Schema & Integridade:** `160 / 160` migrations limpas (`finished_at IS NOT NULL AND rolled_back_at IS NULL`), `169` tabelas, `172` policies RLS em `164` tabelas, `0` índices inválidos, `0` contatos/leads órfãos e paridade `100%` nas 12 tabelas verificadas.
  - **RLS vivo (`prospector_app`, `NOSUPERUSER NOBYPASSRLS`):** sem `app.current_tenant_id` retornou `0` linhas; `org_drill_alpha` e `org_drill_beta` isoladas com zero vazamento cruzado.
  - **RBAC, `AuditLog` e Idempotência:** `DELETE FROM "Organization"` e `CREATE TABLE` negados para `prospector_app` (`insufficient_privilege`); `UPDATE`/`DELETE` em `"AuditLog"` bloqueados pelo trigger `auditlog_no_mutation`; `ON CONFLICT DO NOTHING` em `DomainEventConsumption` e `unique_violation` em `DomainEventOutbox` confirmados após restore.
  - **Testes negativos fail-closed:** senha errada em `restore-test.sh` → `exit 1` (`stage: "decrypt"`); SQL corrompido com `ON_ERROR_STOP=1` → `exit 3`.
- **Redis DR Isolado (`/tmp/redis_dr_iso`, `:16379`, `--appendonly yes --appendfsync everysec --save 60 1`):**
  - `BGSAVE` + `SHUTDOWN SAVE` + restart: **`REDIS_RESTART_RTO_SEC=0` (< 1s)**, `DBSIZE` preservado (`2` → `2`), chaves BullMQ e idempotência recuperadas integralmente.
- **Bloqueios / Gaps Estruturais Registrados no Drill:**
  1. `scripts/db/restore-test.sh` exige `psql` no `PATH` do host (ao contrário de `backup-encrypted.sh` e `scripts/restore.sh`, não possui fallback `docker exec`).
  2. `scripts/backup/run-backup-restore-drill.ts` possui deriva de nomes de tabelas (`'User'`, `'Account'`, `'Session'`, `'Pipeline'`, `'Stage'` vs `'user'`, `'account'`, `'session'`, `'CrmPipeline'`, `'CrmPipelineStage'`) e depende do `node_modules` compartilhado da worktree raiz (ausente de `pg`/`pathe` nesta worktree).
  3. Cópia remota off-site (`BACKUP_SCP_TARGET` / S3 KMS) não executada por regra estrita de **zero provisionamento pago em cloud**.
  4. *Nota de ambiente:* devido à contenção de `DataFileSync` no `ext4.vhdx` do Docker Desktop causada por testes paralelos em `prospectordb_test`, a instância PG 17.12 isolada de destino rodou em `tmpfs` (`/dev/shm/pg_dr_iso`, 1 GB); em produção EC2/RDS com volumes maiores em EBS `gp3`, o RTO escalará conforme tamanho do banco e IOPS provisionado.

---

## 6. Riscos e Mitigações Obrigatórias

| Risco | Severidade | Impacto | Mitigação Obrigatória |
|---|---|---|---|
| **SPOF na EC2 Single-Node (Estágio 1)** | **Alta** | Queda de hardware/AZ tira Web, Worker e Postgres do ar simultaneamente. | Automatizar `backup-encrypted.sh` para S3 cross-region + Terraform para recriação rápida; migrar BD para RDS ou ir para Estágio 2 ao atingir gatilhos. |
| **Ausência atual de backup automático em prod** | **Crítica** | Perda irreversível de dados de clientes/AuditLog em falha de disco ou erro humano. | **Ação imediata pré-launch:** ativar `systemd timer` / `cron` com `backup-encrypted.sh` + upload S3 criptografado KMS + `restore-test.sh` semanal. |
| **Perda de jobs BullMQ no Redis em restart** | **Alta** | `docker-compose.yml` não habilita `--appendonly yes`; queda do container pode perder até 60s–1h de jobs em fila. | Habilitar `--appendonly yes --appendfsync everysec` no Redis + depender de `DomainEventOutbox` no Postgres para reprocessamento durável. |
| **Docker Daemon `:2375` exposto em dev** | **Crítica** | Risco de RCE e comprometimento de host/credenciais (`DOCKER-REMOTE-DAEMON.md`). | Fechar porta `:2375` no firewall imediatamente e usar **AWS SSM Session Manager** (sem SSH público) na EC2 de produção. |
| **Deploy via `scp` de `dist/` + `node_modules/`** | **Média** | Drift de dependências nativas, falta de imutabilidade e janela durante troca de pastas (`deploy-ec2.ps1` sem gate fail-closed). | Depreciar `deploy-ec2.ps1` legado ou equalizá-lo ao `deploy-ec2.sh`; evoluir EC2 para `docker pull` de imagem assinada no GHCR/ECR (`production.yaml`). |
| **Vazamento de segredo/PII em backup ou restore** | **Alta** | Exposição de CPF/e-mail/tokens em dumps em texto puro no disco. | Pipeline em stream (`pg_dump \| gzip \| openssl aes-256-cbc -pbkdf2`), nunca gravar `.sql` em claro no host; usar KMS + rotação periódica. |
| **Overengineering prematuro com EKS** | **Média** | Queima de ~US$ 1.100+/mês e tempo de engenharia mantendo K8s sem demanda real. | Manter `charts/birthhub-360/` congelado-saudável (`helm lint` em CI) e só ativar EKS mediante gatilhos objetivos abaixo. |

---

## 7. Critérios Objetivos de Migração (Gatilhos Quantificáveis)

Nenhuma migração de estágio deve ocorrer por preferência subjetiva; a transição exige **pelo menos 2 gatilhos** sustentados por ≥ 14 dias (ou 1 gatilho contratual/compliance bloqueante):

### 7.1 Gatilhos: Estágio 1 (EC2) → Estágio 2 (ECS / Fargate + RDS Multi-AZ)

1. **Saturação de Recurso / Concorrência:** CPU média sustentada > **70%** ou memória > **80%** na EC2 em horário comercial, ou `pg_pool_waiting_requests > 0` frequente mesmo após tuning de pool (`max: 10–20`).
2. **Volume de Tráfego e Tenants:** > **40–50 organizações ativas** ou > **150 req/s** sustentados / > **500 jobs BullMQ concorrentes** exigindo escalonamento independente entre Web e Worker.
3. **Requisito de Disponibilidade (SLA):** Compromisso contratual de **SLA ≥ 99,9%** (máx. ~43 min downtime/mês) incompatível com manutenção single-AZ ou janela de deploy single-node.
4. **RPO/DR Rigoroso:** Exigência de **RPO ≤ 5 min (PITR automático)** e failover automático de banco de dados (< 2 min) sem intervenção humana.
5. **Cadência de Engenharia:** ≥ **3 deploys/dia** por múltiplos times exigindo rollback automático (Circuit Breaker) e zero-downtime rolling update gerenciado.

### 7.2 Gatilhos: Estágio 2 (ECS/Fargate) → Estágio 3 (EKS + `charts/birthhub-360/`)

1. **Escala / Eficiência de Compute:** Frota acima de **15–20 tasks Fargate contínuas** ou **> 300–500 req/s**, onde bin-packing em nós EC2/Karpenter (Spot + Reserved) reduz o custo por vCPU em ≥ 25% frente ao Fargate, compensando os US$ 73/mês + operação do EKS.
2. **Requisito Enterprise / BYOC / Soberania:** Cliente enterprise exigindo implantação **on-premise ou VPC própria em Kubernetes** (Helm chart `charts/birthhub-360/` — alinhado ao **ADR-011**).
3. **Topologia Multi-Serviço / Autoscaling por Fila:** Necessidade de **KEDA** escalando workers por profundidade exata de fila BullMQ (`bullmq_queue_waiting_jobs`) e canary/blue-green avançado via **Argo Rollouts** (`rollout.yaml`).
4. **Capacidade do Time:** Equipe com dedicação formal de SRE/Platform Engineering para operar upgrades trimestrais de Kubernetes, CNI e add-ons sem comprometer entregas de produto.

---

## 8. Checklist de Prontidão para Lançamento na EC2 (P0 antes do Go-Live)

1. Provisionar rede/EC2/S3/KMS via Terraform em `infrastructure/terraform/` (`sa-east-1`, sem secrets hardcoded).
2. Ativar **backup automático diário** via `scripts/db/backup-encrypted.sh` + upload S3 SSE-KMS + teste semanal automatizado com `scripts/db/restore-test.sh`.
3. Subir **worker dedicado (`worker.ts`)** com `ENABLE_EMBEDDED_WORKERS=false` no processo web e `--appendonly yes` no Redis.
4. Configurar **ALB + ACM (TLS 1.3)** ou Caddy TLS com `SECURE_COOKIES=true` e `TRUST_PROXY=true`.
5. Ligar **Alertmanager** com receptor real (Slack/SNS/PagerDuty) para `InstanceDown`, `HighErrorRate5xx`, `DbPoolSaturated`, `RedisConnectionDown` e `QueueStalled`.
6. Corrigir deriva de nomes de tabelas em `scripts/backup/run-backup-restore-drill.ts` (`user`, `account`, `session`, `CrmPipeline`, `CrmPipelineStage`) e equiparar `deploy-ec2.ps1` ao comportamento fail-closed de `deploy-ec2.sh`.
