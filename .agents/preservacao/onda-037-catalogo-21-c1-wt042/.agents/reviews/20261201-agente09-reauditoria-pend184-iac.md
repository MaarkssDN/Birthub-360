# PARECER — Agente 09 (Silas) · Auditor Independente

- MISSÃO: REAUDITORIA INDEPENDENTE — PEND-184 (IaC AWS)
- DATA: 2026-12-01
- REF AUDITADA: `onda-032/pend184-iac-audit` @ `91881064a0` (worktree `D:\Github\Birthub-360-worktrees\onda-032-pend184\wt-91-iac`, leitura via `git show`/`git diff` por sparse-checkout)
- BASE: `ae395c348e`
- REGIME: SOMENTE-LEITURA em código; este parecer é a única escrita.

## VEREDITO: **APROVADO_COM_RESSALVAS**

O ref cumpre o objetivo do PEND-184 no nível de rascunho: remove credenciais/identificadores fixos dos scripts de deploy, saneia `StrictHostKeyChecking`, cria fundação Terraform coerente e não aplicada, e declara honestamente os handoffs pendentes. As ressalvas abaixo são de qualidade/higiene, não bloqueadores para um rascunho que explicitamente não foi aplicado (credenciais cloud ausentes — dependência humana B2.7).

---

## 1. Escopo do diff (3 commits, 16 arquivos, +709/−32)

| Commit | Conteúdo | Avaliação |
|---|---|---|
| `8ec0e693d9` | Sanitização `deploy-ec2.sh/.ps1`, `deploy-aws.ps1` + regras `.gitignore` Terraform | Correto |
| `90438bf361` | `infrastructure/terraform/` — 11 arquivos novos (+567) | Coerente (rascunho) |
| `91881064a0` | Relatório `.agents/runs/20261201-agente91-pend184.md` (+79) | Honesto e bem documentado |

Diff total vs base confirmado: somente os arquivos listados — nenhuma alteração oportunista fora do escopo (P3 respeitado).

## 2. Scripts de deploy — IP/PEM removidos? ✅ SIM

- `deploy-aws.ps1`: `3.143.251.44` removido; `$KEY_CANDIDATES` não contém mais `C:\Users\marce\...` nem `OneDrive\...\CHAVE AWS BIRTHUB 360.pem`. Host vem de `BIRTHHUB_EC2_HOST` (default `""`), chave de `BIRTHHUB_SSH_KEY`/`~/.ssh/` — **fail-closed** com `exit 1` se host ou chave ausentes.
- `deploy-ec2.ps1`: defaults hardcoded substituídos por env vars com `exit 1` se vazio. Correto.
- `deploy-ec2.sh`: `${BIRTHHUB_EC2_HOST:?...}` e `${BIRTHHUB_SSH_KEY:?...}` — fail-closed nativo do bash. Correto.
- `git grep "StrictHostKeyChecking=no\|3\.143\.251\.44"` nos scripts de deploy @ HEAD: **zero ocorrências**. `deploy-aws.ps1` tem 9× `StrictHostKeyChecking=accept-new` (correto — TOFU anti-MITM, não `no`).

**RESSALVA R1 (menor):** `deploy-ec2.sh` não passa nenhuma opção `StrictHostKeyChecking` ao `ssh`/`scp`. O default `ask` pode bloquear deploys não interativos em primeiro acesso (e não há pinning de `known_hosts`). Não é regressão — o script anterior também não tinha — mas o saneamento de `accept-new` aplicado ao `deploy-aws.ps1` não foi replicado aqui. Sugestão: adicionar `-o StrictHostKeyChecking=accept-new` nos `ssh`/`scp` do `deploy-ec2.sh` em missão futura.

**RESSALVA R2 (informativa):** o IP `3.143.251.44` permanece em `docs/**`, `.agents/reviews/**`, `.agents/handoffs/**` e `.agents/runs/**` como documentação da realidade operacional atual. IP público não é segredo; fora do escopo do PEND (que mirava os scripts). Aceitável.

## 3. Terraform — rascunho coerente? ✅ SIM (com ressalvas de cobertura)

Arquivos: `versions.tf`, `providers.tf`, `variables.tf`, `network.tf`, `compute.tf`, `storage.tf`, `backup.tf`, `observability.tf`, `outputs.tf`, `backend.tf` (pré-existente, confirmado no histórico), `.terraform.lock.hcl` (aws 5.100.0).

Pontos positivos verificados:
- **Security groups:** 80/443 com `0.0.0.0/0` (correto para app web pública); **22 só via `dynamic ingress` condicionado a `allowed_ssh_cidr` (default `""` = sem regra SSH)** — postura SSM Session Manager por default. Nenhuma regra 5432. Egress `-1`/`0.0.0.0/0` é padrão aceitável para nó de app.
- **EC2:** AL2023 via `data.aws_ami` (most_recent), EBS gp3 `encrypted = true`, `metadata_options http_tokens = "required"` (IMDSv2), `lifecycle.ignore_changes = [ami]`.
- **IAM:** role com trust `ec2.amazonaws.com`, policies gerenciadas AWS (`SSMManagedInstanceCore`, `CloudWatchAgentServerPolicy`), profile dedicado. Role de backup com trust `backup.amazonaws.com` + policies `service-role` corretas. **Sem credenciais/keys hardcoded** — `key_name` é variável com default vazio.
- **S3 backups:** versioning Enabled, SSE AES256, `public_access_block` completo (4 flags), lifecycle com expiração + noncurrent + abort multipart. Nome inclui `account_id` (evita colisão global). ✅
- **AWS Backup:** vault + plano diário `cron(0 5 * * ? *)` (02:00 BRT), `delete_after = 30`, selection por instance ID real. Resolve diretamente a lacuna "backup sem agendamento" no nível EBS/EC2. ✅
- **Observabilidade:** SNS + subscription email condicional (`count`) + 2 alarmes CloudWatch (StatusCheckFailed, CPU>80%). Mínimo coerente; métricas de app explicitamente delegadas ao Agente 95. ✅
- **Outputs** úteis (`app_eip` orienta atualizar `BIRTHHUB_EC2_HOST`). Variáveis documentadas; README mapeia cobertura × lacunas × handoffs (19-Bruno pg_dump, 95-Íon métricas app, 92-Kora k8s, 93-Max compose). Transparência exemplar.

**RESSALVA R3 (cobertura, declarada):** backup é EBS crash-consistent apenas; Postgres/Redis/Qdrant/MinIO rodam no mesmo nó e **não há RDS nem dump lógico agendado** — o próprio README delega `pg_dump`→S3 ao Agente 19 e snapshot lógico ao 19/95. Correto para rascunho; **não fecha sozinho o PEND-184** — depende dos handoffs.

**RESSALVA R4 (topologia):** subnet pública única (`map_public_ip_on_launch = true`), single-AZ (`names[0]`), sem NAT/VPC endpoints — todos recursos na internet. Aceitável para single-node com EIP, mas o SG é a única barreira; reforça a importância de `allowed_ssh_cidr`/SSM e do TLS (que hoje é HTTP na porta 80 conforme reviews anteriores — achado pré-existente fora deste escopo).

## 4. terraform fmt / validate — ⚠️ NÃO VERIFICÁVEL PELO AUDITOR

Binário `terraform` ausente no ambiente do auditor (`which terraform` → not found). Validação por inspeção:
- Sintaxe HCL consistente em todos os arquivos (blocos balanceados, interpolações `${local.name}`/`${var.*}` corretas, `dynamic "ingress"` com `for_each`/`content` válidos).
- `aws_backup_selection.resources` usa ARN construído manualmente — válido, embora `aws_instance.app.arn` seria mais idiomático (o formato `arn:aws:ec2:region:account:instance/id` está correto).
- `aws_eip` sem `instance` + association separada — válido (evita replace do EIP).
- `.terraform.lock.hcl` assinado para provider 5.100.0 compatível com `~> 5.0`. ✅

O relatório do agente 91 declara `terraform validate: Success` e `fmt` limpo; o lock file corrobora uso real de `init`. Não pude reproduzir — registro como **não verificado independentemente**, não como falha.

## 5. Secrets no diff — ✅ NENHUM

Varredura do diff completo: nenhum valor de chave, token, senha ou PEM. `alarm_email`, `allowed_ssh_cidr`, `key_name` são variáveis sem default sensível. `.gitignore` ganhou regras corretas e completas: `**/.terraform/`, `*.tfstate`, `*.tfstate.*`, `crash*.log`, `override.tf*`, `.terraformrc`/`terraform.rc`, `*.tfvars` com exceção `!*.tfvars.example`; `.terraform.lock.hcl` permanece versionável (correto — deve ser commitado). `backend.tf` pré-existente referencia apenas nomes de bucket/tabela, sem segredos. ✅

## 6. Conclusão

O ref é um rascunho honesto, cirúrgico e bem governado: PEND-184 parcialmente endereçado em código (fundação IaC + backup agendado EBS + alarmes infra + scripts saneados). **APROVADO_COM_RESSALVAS** — ressalvas R1–R4 acima, sendo R3 a mais material (backup lógico e métricas de app ainda são handoffs abertos; o PEND só fecha com 19-Bruno e 95-Íon). Nenhum bloqueador de segurança ou governança encontrado.

**Recomendação ao Coordenador:** aceitar o ref como fundação; manter PEND-184 aberto até evidência dos handoffs (pg_dump agendado→S3, métricas de app, revisão do plan Terraform quando credenciais existirem) e considerar follow-up para `StrictHostKeyChecking` no `deploy-ec2.sh`.
