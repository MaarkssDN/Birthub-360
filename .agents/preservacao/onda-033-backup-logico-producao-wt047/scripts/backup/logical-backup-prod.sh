#!/usr/bin/env bash
# scripts/backup/logical-backup-prod.sh — Backup lógico agendado de produção
# Agente 19 (Bruno) — PEND-184 / sanidade de backup (01/12/2026)
#
# Gera dumps LÓGICOS (não crash-consistent) dos três stores com estado do
# single-node EC2 e envia para destino off-box configurável:
#
#   1. Postgres  — delega a scripts/db/backup-encrypted.sh (pg_dump|pg_dumpall
#                  -> gzip -> AES-256-CBC -> verificação de integridade).
#                  Requer BACKUP_ENCRYPTION_PASSPHRASE (fail-closed lá dentro).
#   2. Qdrant    — snapshot por coleção via API REST (:6333), baixado do host.
#   3. MinIO     — tar.gz do volume Docker (default) via container auxiliar.
#
# Upload: BACKUP_DEST_MODE=s3 usa `aws s3 sync` para BACKUP_S3_DEST (fail-closed
# sem AWS CLI/credenciais). BACKUP_DEST_MODE=local mantém apenas no staging
# local (útil para drill; produção deve usar s3).
#
# Nada aqui é aplicado automaticamente: o agendamento é entregue via systemd
# timer ou cron — ver scripts/backup/README-PROD.md.
#
# Variáveis (todas opcionais exceto as marcadas):
#   BACKUP_ENV_FILE            env file extra (default /etc/birthhub-360/backup.env)
#   BACKUP_STAGING_ROOT        raiz local dos runs (default /var/backups/birthhub/logical)
#   BACKUP_RETENTION_DAYS      retenção LOCAL em dias (default 14; 0 desativa)
#   BACKUP_DEST_MODE           s3 | local (default: s3 se BACKUP_S3_DEST set, senão local)
#   BACKUP_S3_DEST             s3://bucket/prefix — OBRIGATÓRIO se mode=s3
#   BACKUP_AWS_REGION          região AWS (default: AWS_REGION ou us-east-1)
#   BACKUP_POSTGRES            1|0 (default 1)
#   BACKUP_POSTGRES_CONTAINER  container pg_dump fallback (auto-detect se vazio)
#   BACKUP_QDRANT              1|0 (default 1)
#   BACKUP_QDRANT_URL          default http://127.0.0.1:6333
#   BACKUP_MINIO               1|0 (default 1)
#   BACKUP_MINIO_CONTAINER     default birthhub_minio
#   BACKUP_MINIO_VOLUME        default birthhub_miniodata
#   BACKUP_HELPER_IMAGE        imagem p/ tar do volume (default alpine:3.20)
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"

die() { echo "[logical-backup] ERRO: $*" >&2; exit 1; }
log() { echo "[logical-backup] $*"; }
leg_fail() { echo "[logical-backup] PERNA FALHOU: $*" >&2; return 1; }

# --- Carrega envs: arquivo dedicado -> .env do repo (DATABASE_URL, POSTGRES_*, MINIO_*)
ENV_FILE="${BACKUP_ENV_FILE:-/etc/birthhub-360/backup.env}"
if [ -f "$ENV_FILE" ]; then
  set -a; # shellcheck disable=SC1090
  . "$ENV_FILE"; set +a
fi
if [ -f "$REPO_ROOT/.env" ]; then
  set -a; # shellcheck disable=SC1091
  . "$REPO_ROOT/.env"; set +a
fi

# --- Configuração
STAGING_ROOT="${BACKUP_STAGING_ROOT:-/var/backups/birthhub/logical}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"
DEST_MODE="${BACKUP_DEST_MODE:-}"
S3_DEST="${BACKUP_S3_DEST:-}"
AWS_REGION="${BACKUP_AWS_REGION:-${AWS_REGION:-us-east-1}}"

BACKUP_POSTGRES="${BACKUP_POSTGRES:-1}"
BACKUP_QDRANT="${BACKUP_QDRANT:-1}"
BACKUP_MINIO="${BACKUP_MINIO:-1}"

QDRANT_URL="${BACKUP_QDRANT_URL:-http://127.0.0.1:6333}"
MINIO_CONTAINER="${BACKUP_MINIO_CONTAINER:-birthhub_minio}"
MINIO_VOLUME="${BACKUP_MINIO_VOLUME:-birthhub_miniodata}"
HELPER_IMAGE="${BACKUP_HELPER_IMAGE:-alpine:3.20}"

TS="$(date -u +%Y%m%dT%H%M%SZ)"
RUN_DIR="$STAGING_ROOT/$TS"
FAILED=0

# Resolve modo de destino (fail-closed).
if [ -z "$DEST_MODE" ]; then
  if [ -n "$S3_DEST" ]; then DEST_MODE="s3"; else DEST_MODE="local"; fi
fi
case "$DEST_MODE" in
  s3)
    [ -n "$S3_DEST" ] || die "BACKUP_DEST_MODE=s3 exige BACKUP_S3_DEST (ex.: s3://bucket/prefix)."
    [[ "$S3_DEST" == s3://* ]] || die "BACKUP_S3_DEST deve começar com s3://."
    command -v aws >/dev/null 2>&1 || die "BACKUP_DEST_MODE=s3 mas AWS CLI não encontrado no PATH."
    ;;
  local) ;;
  *) die "BACKUP_DEST_MODE inválido: '$DEST_MODE' (use s3|local)." ;;
esac

mkdir -p "$RUN_DIR" || die "não foi possível criar $RUN_DIR"
log "run=$TS destino=$DEST_MODE staging=$RUN_DIR"

# ---------------------------------------------------------------------------
# Perna 1 — Postgres (delega ao script criptografado existente; sem duplicar)
# NOTA: como as pernas são invocadas via `|| FAILED=1`, errexit fica suprimido
# dentro delas — toda falha relevante é tratada com `if !`/retorno explícito.
# ---------------------------------------------------------------------------
backup_postgres() {
  [ "$BACKUP_POSTGRES" = "1" ] || { log "postgres: desabilitado (BACKUP_POSTGRES=0)"; return 0; }

  # Detecta container Postgres em docker (fallback do backup-encrypted.sh).
  local container="${BACKUP_POSTGRES_CONTAINER:-}"
  if [ -z "$container" ]; then
    local cand
    for cand in birthhub_postgres postgres birthub_postgres birthhub-app; do
      if docker ps --format '{{.Names}}' 2>/dev/null | grep -qx "$cand"; then
        container="$cand"; break
      fi
    done
  fi
  if [ -n "$container" ]; then
    export BACKUP_DOCKER_CONTAINER="$container"
    log "postgres: container docker usado como fallback: $container"
  fi

  # DATABASE_URL do .env vira BACKUP_DATABASE_URL (dump via URL — ex.: banco
  # fora do host); sem URL, o backup-encrypted cai no pg_dump no container.
  if [ -z "${BACKUP_DATABASE_URL:-}" ] && [ -n "${DATABASE_URL:-}" ]; then
    export BACKUP_DATABASE_URL="$DATABASE_URL"
    log "postgres: DATABASE_URL do .env será usada como BACKUP_DATABASE_URL."
  fi

  # backup-encrypted.sh é fail-closed (passphrase, integridade round-trip).
  # BACKUP_SCP_TARGET desligado aqui: o upload off-box é deste orquestrador.
  if ! BACKUP_DIR="$RUN_DIR/postgres" BACKUP_DEST_DIR="$RUN_DIR/postgres" \
       BACKUP_RETENTION_DAYS=0 BACKUP_SCP_TARGET="" \
       bash "$SCRIPT_DIR/../db/backup-encrypted.sh"; then
    leg_fail "postgres: backup-encrypted.sh retornou erro (ver log acima)."
    return 1
  fi
  log "postgres: dump criptografado gerado em $RUN_DIR/postgres"
  return 0
}

# ---------------------------------------------------------------------------
# Perna 2 — Qdrant (snapshot por coleção via API REST publicada no host)
# ---------------------------------------------------------------------------
backup_qdrant() {
  [ "$BACKUP_QDRANT" = "1" ] || { log "qdrant: desabilitado (BACKUP_QDRANT=0)"; return 0; }
  command -v curl >/dev/null 2>&1 || { leg_fail "qdrant: curl não encontrado no PATH."; return 1; }

  local outdir="$RUN_DIR/qdrant"
  mkdir -p "$outdir" || { leg_fail "qdrant: não foi possível criar $outdir"; return 1; }

  local collections_resp collections
  if ! collections_resp="$(curl -fsS --max-time 30 "$QDRANT_URL/collections" 2>/dev/null)"; then
    leg_fail "qdrant: API indisponível em $QDRANT_URL (container fora ou porta 6333 não publicada no host?)."
    return 1
  fi
  collections="$(printf '%s' "$collections_resp" | grep -o '"name":"[^"]*"' | cut -d'"' -f4 | sort -u || true)"
  if [ -z "$collections" ]; then
    log "qdrant: nenhuma coleção encontrada; nada a salvar."
    return 0
  fi

  local coll snap_name snap_file create_resp
  while IFS= read -r coll; do
    [ -n "$coll" ] || continue
    # Cria snapshot: PUT é o verbo oficial da API; POST aceito como fallback.
    create_resp="$(curl -fsS --max-time 300 -X PUT "$QDRANT_URL/collections/$coll/snapshots" 2>/dev/null \
      || curl -fsS --max-time 300 -X POST "$QDRANT_URL/collections/$coll/snapshots" 2>/dev/null \
      || true)"
    snap_name="$(printf '%s' "$create_resp" | grep -o '"name":"[^"]*"' | head -1 | cut -d'"' -f4)"
    if [ -z "$snap_name" ]; then
      leg_fail "qdrant: falha ao criar snapshot da coleção '$coll' (resposta: ${create_resp:-vazia})."
      return 1
    fi

    snap_file="$outdir/${coll}-${snap_name}"
    if ! curl -fsS --max-time 600 -o "$snap_file" \
         "$QDRANT_URL/collections/$coll/snapshots/$snap_name" 2>/dev/null; then
      leg_fail "qdrant: download do snapshot '$snap_name' (coleção '$coll') falhou."
      return 1
    fi
    if [ ! -s "$snap_file" ]; then
      leg_fail "qdrant: snapshot '$snap_name' (coleção '$coll') baixado vazio."
      return 1
    fi
    log "qdrant: coleção '$coll' -> $(basename "$snap_file") ($(wc -c < "$snap_file") bytes)"
  done <<< "$collections"
  return 0
}

# ---------------------------------------------------------------------------
# Perna 3 — MinIO (arquivo tar.gz do volume Docker via container auxiliar)
# ---------------------------------------------------------------------------
backup_minio() {
  [ "$BACKUP_MINIO" = "1" ] || { log "minio: desabilitado (BACKUP_MINIO=0)"; return 0; }
  command -v docker >/dev/null 2>&1 || { leg_fail "minio: docker não encontrado no PATH."; return 1; }
  docker ps --format '{{.Names}}' 2>/dev/null | grep -qx "$MINIO_CONTAINER" \
    || { leg_fail "minio: container '$MINIO_CONTAINER' não está rodando."; return 1; }
  docker volume inspect "$MINIO_VOLUME" >/dev/null 2>&1 \
    || { leg_fail "minio: volume '$MINIO_VOLUME' não existe."; return 1; }

  local out="$RUN_DIR/minio-data-$TS.tar.gz"
  # Helper container monta o volume read-only e grava o tar.gz no run dir.
  # Consistência: objetos MinIO são imutáveis após escrita; o tar do volume vivo
  # é aceitável para DR. Para mirror objeto-a-objeto, ver README-PROD.md (mc).
  if ! docker run --rm \
       -v "$MINIO_VOLUME:/data:ro" \
       -v "$RUN_DIR:/backup" \
       "$HELPER_IMAGE" \
       tar -czf "/backup/$(basename "$out")" -C /data .; then
    leg_fail "minio: falha ao arquivar volume '$MINIO_VOLUME' com imagem '$HELPER_IMAGE'."
    return 1
  fi
  if [ ! -s "$out" ]; then
    leg_fail "minio: arquivo gerado vazio ou ausente: $out"
    return 1
  fi
  log "minio: volume '$MINIO_VOLUME' -> $(basename "$out") ($(wc -c < "$out") bytes)"
  return 0
}

# ---------------------------------------------------------------------------
# Manifesto + checksums + upload + retenção
# ---------------------------------------------------------------------------
write_manifest() {
  local manifest="$RUN_DIR/MANIFEST.txt"
  {
    echo "birthhub360 logical backup"
    echo "timestamp_utc: $TS"
    echo "hostname: $(hostname 2>/dev/null || echo unknown)"
    echo "git_sha: $(git -C "$REPO_ROOT" rev-parse --short HEAD 2>/dev/null || echo unknown)"
    echo "dest_mode: $DEST_MODE"
    echo "s3_dest: ${S3_DEST:-local-only}"
    echo "components: postgres=$BACKUP_POSTGRES qdrant=$BACKUP_QDRANT minio=$BACKUP_MINIO"
    echo "generated_at: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  } > "$manifest"
  (cd "$RUN_DIR" && find . -type f ! -name SHA256SUMS -exec sha256sum {} + | sort -k2) > "$RUN_DIR/SHA256SUMS"
  log "manifesto: $manifest (+ SHA256SUMS)"
}

upload_artifacts() {
  case "$DEST_MODE" in
    local)
      log "destino local: artefatos em $RUN_DIR (sem upload off-box)."
      ;;
    s3)
      local dest="$S3_DEST"
      [[ "$dest" == */ ]] || dest="$dest/"
      dest="${dest}$TS/"
      export AWS_DEFAULT_REGION="$AWS_REGION"
      log "upload s3: $RUN_DIR -> $dest"
      aws s3 sync "$RUN_DIR" "$dest" --only-show-errors \
        || die "upload S3 falhou ($RUN_DIR -> $dest). Artefatos locais preservados em $RUN_DIR."
      log "upload s3: concluído."
      ;;
  esac
}

apply_retention() {
  if [ "$RETENTION_DAYS" != "0" ] && [ -d "$STAGING_ROOT" ]; then
    local purged
    purged="$(find "$STAGING_ROOT" -mindepth 1 -maxdepth 1 -type d -mtime "+$RETENTION_DAYS" 2>/dev/null | wc -l)"
    find "$STAGING_ROOT" -mindepth 1 -maxdepth 1 -type d -mtime "+$RETENTION_DAYS" -exec rm -rf {} + 2>/dev/null || true
    log "retenção local: ${RETENTION_DAYS}d — $purged run(s) antigo(s) removido(s)."
    log "retenção S3: delegada ao lifecycle do bucket (Terraform infrastructure/terraform/storage.tf,"
    log "              var.s3_backup_retention_days). Este script não apaga objetos remotos."
  fi
}

# --- Execução: cada perna falha o run inteiro (fail-closed, sem backup parcial falso)
backup_postgres || FAILED=1
backup_qdrant   || FAILED=1
backup_minio    || FAILED=1

if [ "$FAILED" -ne 0 ]; then
  die "uma ou mais pernas falharam — run $TS marcado como FALHO (artefatos parciais em $RUN_DIR para diagnóstico)."
fi

write_manifest
upload_artifacts
apply_retention
log "backup lógico concluído com sucesso: $TS"
