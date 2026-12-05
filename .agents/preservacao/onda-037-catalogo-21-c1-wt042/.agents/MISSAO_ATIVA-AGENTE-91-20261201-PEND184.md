# MISSAO_ATIVA — AGENTE 91 (Terra) · PEND-184 IaC/AWS Saneamento (01/12/2026)

- MISSÃO_ID: B360-AGENTE91-PEND184-20261201
- PAPEL: Agente 91 — Terra (IaC e Provisionamento AWS) — EXECUÇÃO (auditoria/rascunho permitido; sem credenciais cloud)
- INÍCIO: 2026-12-01 (-03:00) · EXPIRAÇÃO: +8h
- ORIGEM: PEND-184 (ONDA-032 "Fundação de produção", P1): "Produção sem fundação: IaC AWS inexistente (EC2 3.143.251.44 ad-hoc c/ IP+PEM hardcoded) + observabilidade zero em prod + backup prod sem agendamento (PITR Neon 6h < RPO 24h; Qdrant/MinIO sem cobertura)". Owners: 91-Terra/95-Íon/19-Bruno. Condição: credenciais cloud ausentes — dependência humana; auditoria e rascunho permitidos.
- ESCOPO: inventário e saneamento de IaC no repo (terraform/, infrastructure/, charts/, deploy-*.ps1, deploy-ec2.*, fly.toml, Caddyfile.oci, nginx/, docker/, Dockerfile*, docker-compose*). Arquivos de outros donos (docker-compose=93-Max, charts=92-Kora, workflows=94-Tess): documentar como handoff, salvo cobertura explícita do PEND.
- BASE: `ae395c348e` (`integracao/candidata-consolidada-20261129`) — linha candidata consolidada usada pelas missões recentes.
- WORKTREE/BRANCH: `D:\Github\Birthub-360-worktrees\onda-032-pend184\wt-91-iac` → `onda-032/pend184-iac-audit` @ base `ae395c348e`.
- PROIBIÇÕES: sem push/merge/deploy/force-push/reset/clean/prune/gc; nunca `git add -A`/`git add .`; commit só por lista explícita; não tocar checkout principal nem outras worktrees; sem `terraform plan/apply` contra infra real; sem expor segredos reais em commits.
- RELATÓRIO: `.agents/runs/20261201-agente91-pend184.md`.
- ENCERRAMENTO: status ENCERRADA (data, SHA). NUNCA apagar o lock.
- STATUS: ENCERRADA (2026-12-01 — branch `onda-032/pend184-iac-audit` @ worktree `D:\Github\Birthub-360-worktrees\onda-032-pend184\wt-91-iac` (sparse-checkout). Commits: `8ec0e693d9` (deploy-ec2.sh/.ps1 + deploy-aws.ps1 sem IP/PEM hardcoded, StrictHostKeyChecking=accept-new, fail-closed env; .gitignore Terraform), `90438bf361` (rascunho Terraform AWS: VPC/EC2/EIP/IAM/S3 backups/AWS Backup/SNS+CW — terraform validate Success, fmt limpo), `91881064a0` (relatório). PEND-184 endereçado como rascunho: IaC AWS inexistente → fundação em código não aplicada; pendências = credenciais cloud (B2.7), dump lógico (19-Bruno), métricas de app (95-Íon), decisão sobre configs legadas fly.toml/Caddyfile.oci/setup_docker.sh. Relatório: `.agents/runs/20261201-agente91-pend184.md`.)
