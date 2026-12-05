# Backup lógico de produção — Birth Hub 360

Agente 19 (Bruno) · PEND-184 · 01/12/2026

## Por que existe

A produção (EC2 single-node, `docs/operations/PRODUCTION_ARCHITECTURE.md`) hoje
só tem backup **EBS crash-consistent** via AWS Backup diário — rascunho
Terraform na branch `onda-032/pend184-iac-audit`
(`infrastructure/terraform/backup.tf`, NÃO mergeada). Crash-consistent não é
dump lógico: restaurar exige subir o volume inteiro e a janela de
consistência do Postgres/Qdrant/MinIO não é garantida.

Este pacote entrega o **dump lógico agendado** dos três stores com estado:

| Store   | Artefato                                              | Método |
| ------- | ----------------------------------------------------- | ------ |
| Postgres| `postgres/birthhub_backup_*.sql.gz.enc` (AES-256)     | `scripts/db/backup-encrypted.sh` (pg_dump/pg_dumpall → gzip → openssl → verificação round-trip) |
| Qdrant  | `qdrant/<coleção>-<snapshot>`                          | API REST `/collections/{c}/snapshots` (PUT, fallback POST) + download |
| MinIO   | `minio-data-<ts>.tar.gz`                               | `docker run` helper monta `birthhub_miniodata:ro` e gera tar.gz |

Cada run gera `MANIFEST.txt` + `SHA256SUMS` e vai para
`<staging>/<UTC-timestamp>/`.

## Arquivos

- `logical-backup-prod.sh` — orquestrador (fail-closed, `set -euo pipefail`).
- `systemd/birthhub-backup.service` + `.timer` — agendamento systemd (03:30 UTC).
- `backup.env.example` — template de variáveis (copiar para `/etc/birthhub-360/backup.env`, `chmod 600`).
- Alternativa cron (se systemd indisponível):
  `30 3 * * * /home/ubuntu/birthhub-360/scripts/backup/logical-backup-prod.sh >> /var/log/birthhub-backup.log 2>&1`

## Instalação na EC2 (NÃO executado por este pacote — handoff ops)

```bash
# 1. Copiar o repo/deploy para /home/ubuntu/birthhub-360 (fluxo deploy-ec2.sh)
# 2. Instalar unidades:
sudo install -m 644 scripts/backup/systemd/birthhub-backup.service /etc/systemd/system/
sudo install -m 644 scripts/backup/systemd/birthhub-backup.timer   /etc/systemd/system/
# 3. Criar env file:
sudo install -d -m 700 /etc/birthhub-360
sudo install -m 600 scripts/backup/backup.env.example /etc/birthhub-360/backup.env
sudo $EDITOR /etc/birthhub-360/backup.env   # preencher BACKUP_S3_DEST e passphrase
# 4. Validar uma execução manual antes de habilitar o timer:
sudo systemctl start birthhub-backup.service && sudo journalctl -u birthhub-backup.service -n 100
# 5. Agendar:
sudo systemctl enable --now birthhub-backup.timer
systemctl list-timers birthhub-backup.timer
```

## Configuração essencial

| Variável | Obrigatória | Notas |
| -------- | ----------- | ----- |
| `BACKUP_S3_DEST` | sim (modo s3) | `s3://<bucket>/logical` — bucket do Terraform (`output backups_bucket`) ou equivalente |
| `BACKUP_ENCRYPTION_PASSPHRASE` | sim (postgres=1) | AES-256 do dump; provisionar via secret manager/SSM |
| `BACKUP_DATABASE_URL` | condicional | Se Postgres for acessível por URL; senão usa container docker (auto-detect) |
| `BACKUP_QDRANT_URL` | não | default `http://127.0.0.1:6333` (porta publicada pelo compose) |
| `BACKUP_RETENTION_DAYS` | não | default 14 (retenção local do staging) |
| `BACKUP_DEST_MODE` | não | `s3` ou `local`; default infere de `BACKUP_S3_DEST` |

Credenciais AWS: preferir **instance profile/role** da EC2 com `s3:PutObject`
no bucket de backups. O script falha (exit != 0) se `aws` CLI ou credenciais
estiverem ausentes — não existe modo "silenciosamente local" quando
`BACKUP_DEST_MODE=s3`.

## Retenção

- **Local (staging `/var/backups/birthhub/logical`)**: runs mais velhos que
  `BACKUP_RETENTION_DAYS` (default 14) são removidos ao fim de cada execução.
- **S3**: expiração delegada ao **lifecycle rule** do bucket provisionado pelo
  Terraform (`infrastructure/terraform/storage.tf`,
  `var.s3_backup_retention_days`) — versioning + SSE + public-access-block já
  previstos lá. Este script **não** apaga objetos remotos.
- Recomendação: manter ≥14 runs diários locais e deixar o lifecycle S3 ser a
  retenção durável (ajustar `s3_backup_retention_days` no Terraform quando
  mergeado).

## Relação com o Terraform (branch onda-032/pend184-iac-audit)

- `infrastructure/terraform/storage.tf` cria `aws_s3_bucket.backups`
  (`${local.name}-backups-${account_id}`) com versioning, SSE-AES256,
  public-access-block e lifecycle — **é o destino deste script**
  (`output "backups_bucket"`).
- `infrastructure/terraform/backup.tf` agenda AWS Backup diário do EC2/EBS
  (crash-consistent) — **complementar**, não substituto deste dump lógico.
- O rascunho Terraform declara explicitamente que o agendamento de dump lógico
  é handoff do Agente 19 — este pacote é a entrega.

## Restore (ponteiros)

- Postgres: `openssl enc -d -aes-256-cbc -pbkdf2 -pass pass:$BACKUP_ENCRYPTION_PASSPHRASE -in <file>.enc | gunzip > dump.sql` e `psql $DATABASE_URL -f dump.sql` (drill: `scripts/backup/run-backup-restore-drill.ts`, `scripts/db/restore-test.sh`).
- Qdrant: snapshot por coleção — `POST /collections/{c}/snapshots/recover` com o arquivo (ver docs.qdrant.tech).
- MinIO: `tar -xzf minio-data-*.tar.gz` sobre o volume `birthhub_miniodata` (stack parada).

## Limitações conhecidas

- MinIO é arquivamento tar do volume vivo (não `mc mirror` objeto-a-objeto);
  objetos MinIO são imutáveis após escrita, o que torna o tar adequado para DR.
  Se for exigida consistência estrita, ops pode agendar `mc mirror` paralelo
  (imagem `minio/mc`) — não implementado para não adicionar pull de imagem.
- Qdrant requer a porta 6333 publicada no host (compose já publica) ou
  `BACKUP_QDRANT_URL` apontando para endpoint alcançável.
- Sem notificação de falha — observabilidade/alertas são domínio do Agente 95
  (Íon); o exit code != 0 marca a unit systemd como failed.
- Validação local: `bash -n` + `--verify-crypto` do backup-encrypted; sem Docker
  disponível no ambiente de autoria para drill ponta a ponta (ver relatório).
