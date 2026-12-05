# MISSAO_ATIVA — AGENTE 19 (Bruno) · Backup Lógico de Produção (01/12/2026)

- MISSÃO_ID: B360-AGENTE19-BACKUP-LOGICO-20261201
- PAPEL: Agente 19 — Bruno (Integridade, Backup e Sanidade) — EXECUÇÃO
- INÍCIO: 2026-12-01 (-03:00) · EXPIRAÇÃO: +8h
- ORIGEM: PEND-184 (ONDA-032, handoff do Terra/91) + pendência de sanidade: produção EC2 hoje só tem backup EBS crash-consistent (AWS Backup diário, rascunho Terraform na branch `onda-032/pend184-iac-audit`, NÃO mergeada). Falta dump lógico agendado de Postgres + Qdrant + MinIO. Base canônica de produção: single-node EC2 (`docker exec birthhub-app`, containers `birthhub_minio`, `birthhub_qdrant`, Postgres via compose local — ver `docs/operations/PRODUCTION_ARCHITECTURE.md`).
- ESCOPO: novo script de backup lógico agendável (`scripts/backup/**`), reutilizando `scripts/db/backup-encrypted.sh` para a perna Postgres (sem duplicação); snapshot Qdrant via API REST; snapshot/arquivo do volume MinIO; upload para destino configurável (S3 via AWS CLI ou diretório local), fail-closed sem credenciais; retenção documentada; systemd timer + cron alternativo + README de instalação. Referenciar (não duplicar) o bucket S3 do Terraform rascunho (`infrastructure/terraform/storage.tf` na branch onda-032).
- BASE: `ae395c348e` (`integracao/candidata-consolidada-20261129`) — mesma base das missões 20261201.
- WORKTREE/BRANCH: `D:\Github\Birthub-360-worktrees\agente19-backup-logico` → `onda-033/backup-logico-producao`.
- PROIBIÇÕES: sem push/merge/deploy/force-push/reset/clean/prune/gc; nunca `git add -A`/`git add .`; commit só por lista explícita; não tocar checkout principal nem outras worktrees; NÃO aplicar agendamento em produção; sem credenciais hardcoded; sem `terraform apply`.
- RELATÓRIO: `.agents/runs/20261201-agente19-backup-logico.md`.
- ENCERRAMENTO: status ENCERRADA (data, SHA). NUNCA apagar o lock.
- STATUS: EM ANDAMENTO
