# RUN — Agente 19 (Bruno) · Backup lógico de produção (PEND-184) · 01/12/2026

- MISSÃO_ID: B360-AGENTE19-BACKUP-LOGICO-20261201
- STATUS: CONCLUÍDO (script + agendamento entregues; instalação em prod = handoff ops)
- BRANCH: `onda-033/backup-logico-producao` @ base `ae395c348e` (`integracao/candidata-consolidada-20261129`)
- WORKTREE: `D:\Github\Birthub-360-worktrees\agente19-backup-logico` (sparse-checkout: `scripts`, `docs/operations`, `.agents/runs`)
- LOCK: `.agents/MISSAO_ATIVA-AGENTE-19-20261201-BACKUP-LOGICO.md` (repo principal)

## Contexto

- Backup de prod hoje: só EBS crash-consistent (AWS Backup diário, rascunho Terraform na branch NÃO mergeada `onda-032/pend184-iac-audit`, handoff explícito ao Agente 19 em `infrastructure/terraform/backup.tf`).
- `docs/operations/PRODUCTION_ARCHITECTURE.md`: single-node EC2, containers `birthhub-app`, `birthhub_minio`, `birthhub_qdrant`; "hoje não existe backup automático de produção".
- Existentes reutilizados: `scripts/db/backup-encrypted.sh` (Postgres→gzip→AES-256→verificação), `scripts/backup.sh` (dev local), `scripts/backup/run-backup-restore-drill.ts` (drill).

## Entregue

| Arquivo | Conteúdo |
| ------- | -------- |
| `scripts/backup/logical-backup-prod.sh` | Orquestrador fail-closed (`set -euo pipefail`): Postgres via `backup-encrypted.sh` (sem duplicação), Qdrant snapshot por coleção via API REST, MinIO tar.gz do volume Docker via helper container, MANIFEST+SHA256SUMS, upload `aws s3 sync` ou local, retenção local configurável. |
| `scripts/backup/systemd/birthhub-backup.service` | Unit oneshot (Type=oneshot, EnvironmentFile=/etc/birthhub-360/backup.env, ReadWritePaths=/var/backups/birthhub). |
| `scripts/backup/systemd/birthhub-backup.timer` | Diário 03:30 UTC (00:30 BRT), Persistent=true — escalonado do AWS Backup EBS (05:00 UTC). |
| `scripts/backup/backup.env.example` | Template de envs — sem segredos reais. |
| `scripts/backup/README-PROD.md` | Instalação, tabela de envs, retenção, restore, relação com Terraform, limitações. |
| `docs/operations/PRODUCTION_ARCHITECTURE.md` | +1 bullet na seção 4 apontando o pacote (estado "pendente de instalação ops"). |

## Decisões

- **Postgres**: delega a `backup-encrypted.sh` (regra de não-duplicação); `DATABASE_URL` do `.env` vira `BACKUP_DATABASE_URL` (cobre Postgres externo/Neon); fallback container auto-detectado (`birthhub_postgres|postgres|birthub_postgres|birthhub-app`, override `BACKUP_POSTGRES_CONTAINER`). `BACKUP_SCP_TARGET` desligado — upload é do orquestrador.
- **Qdrant**: snapshot oficial por coleção (`PUT /collections/{c}/snapshots`, fallback `POST`; download `GET .../snapshots/{name}`) via porta 6333 publicada no host. Coleta nomes sem jq (grep/sed) para não exigir dependência.
- **MinIO**: tar.gz do volume `birthhub_miniodata` via `docker run --rm -v vol:/data:ro -v run:/backup alpine tar` — sem credenciais extras, sem pull de imagem de app. `mc mirror` objeto-a-objeto documentado como alternativa, não implementado (P2 simplicidade).
- **Destino**: `BACKUP_DEST_MODE=s3` exige `BACKUP_S3_DEST` + AWS CLI + credenciais (fail-closed, exit 1 — testado); `local` para drills. Retenção S3 delegada ao lifecycle rule do bucket Terraform (`s3_backup_retention_days`); retenção local default 14d.
- **Bucket**: referenciado, não duplicado — `aws_s3_bucket.backups` em `infrastructure/terraform/storage.tf` (branch onda-032), output `backups_bucket`; prefixo sugerido `logical/`.

## Validação executada

- `bash -n` nos dois scripts: OK. `shellcheck` indisponível no ambiente.
- `scripts/db/backup-encrypted.sh --verify-crypto`: round-trip AES-256 OK.
- Smoke test `BACKUP_POSTGRES=0 BACKUP_QDRANT=0 BACKUP_MINIO=0 BACKUP_DEST_MODE=local`: exit 0, MANIFEST.txt + SHA256SUMS gerados.
- Fail-closed testado: `BACKUP_DEST_MODE=s3` sem `BACKUP_S3_DEST` → exit 1; sem AWS CLI → exit 1; perna Postgres sem URL/credenciais → run marcado FALHO, exit != 0, demais pernas ainda executadas.
- NÃO testado ponta a ponta (sem Docker/serviços no ambiente Windows de autoria): dump real Postgres, snapshot Qdrant real, tar do volume MinIO, `aws s3 sync` real. Sintaxe e caminhos de falha validados estaticamente; drill em homologação/EC2 é pendência ops (documentada no README).

## Pendências / handoffs

- **Ops/SRE**: instalar units + `/etc/birthhub-360/backup.env` na EC2, executar `systemctl start birthhub-backup.service` manual e conferir `journalctl`; só então `enable --now` o timer. Requer bucket S3 (Terraform mergeado ou bucket manual) + role IAM `s3:PutObject`.
- **Terra (91)**: confirmar nome real do bucket quando `onda-032/pend184-iac-audit` for mergeada (`output backups_bucket`) e alinhar prefixo `logical/`.
- **Íon (95)**: alertar sobre `systemctl --failed` / exit code do timer (sem notificação embutida no script — fora de escopo).
- **Decisão humana**: `BACKUP_ENCRYPTION_PASSPHRASE` e credenciais AWS — provisionamento via secret manager é ação humana.

## SHAs

- Base: `ae395c348e`
- Commits da branch: ver `git log onda-033/backup-logico-producao` (registrados no encerramento do lock).
