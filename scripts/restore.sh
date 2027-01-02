#!/bin/bash
set -euo pipefail

# Carrega variáveis do .env se existir
if [ -f .env ]; then
  export $(cat .env | grep -v '#' | awk '/=/ {print $1}')
fi

if [ -z "${1:-}" ]; then
  echo "Usage: $0 <backup_file.sql> [target_database]"
  exit 1
fi

BACKUP_FILE="$1"
TARGET_DB="${2:-${POSTGRES_DB:-prospectordb}}"

if [ ! -f "$BACKUP_FILE" ]; then
    echo "Error: Backup file not found: $BACKUP_FILE"
    exit 1
fi

# Fail-closed 1: checksum. Sidecar presente tem que conferir; ausente so
# com opt-in explicito RESTORE_ALLOW_NO_CHECKSUM=1 (backup legado).
if [ -f "$BACKUP_FILE.sha256" ]; then
  if ! (cd "$(dirname "$BACKUP_FILE")" && sha256sum -c "$(basename "$BACKUP_FILE").sha256" >/dev/null); then
    echo "Error: checksum nao confere para $BACKUP_FILE (sidecar $BACKUP_FILE.sha256). Restore abortado."
    exit 1
  fi
  echo "Checksum conferido: $BACKUP_FILE.sha256"
elif [ "${RESTORE_ALLOW_NO_CHECKSUM:-0}" != "1" ]; then
  echo "Error: sidecar $BACKUP_FILE.sha256 ausente. Gere o checksum ou defina RESTORE_ALLOW_NO_CHECKSUM=1 para backup legado."
  exit 1
fi

# Fail-closed 2: alvo explicito. Sem argumento de banco, exige
# RESTORE_CONFIRM_TARGET igual ao alvo resolvido (sem default silencioso).
if [ -z "${2:-}" ] && [ "${RESTORE_CONFIRM_TARGET:-}" != "$TARGET_DB" ]; then
  echo "Error: banco alvo nao confirmado. Passe o alvo como 2o argumento ou defina RESTORE_CONFIRM_TARGET=$TARGET_DB."
  exit 1
fi

echo "Restoring from $BACKUP_FILE into $TARGET_DB..."

# Executa psql local ou via container birthhub_postgres se o binário local não existir
if command -v psql >/dev/null 2>&1; then
  PGPASSWORD=$POSTGRES_PASSWORD psql -v ON_ERROR_STOP=1 -h localhost -p ${POSTGRES_PORT:-5434} -U ${POSTGRES_USER:-prospector} -d "$TARGET_DB" < "$BACKUP_FILE"
elif docker ps --format '{{.Names}}' | grep -q '^birthhub_postgres$'; then
  echo "psql local não encontrado. Executando via container birthhub_postgres..."
  docker exec -i birthhub_postgres psql -v ON_ERROR_STOP=1 -U ${POSTGRES_USER:-prospector} -d "$TARGET_DB" < "$BACKUP_FILE"
else
  echo "Erro: psql não encontrado no PATH e container birthhub_postgres não está ativo."
  exit 1
fi

echo "Restore completed successfully from $BACKUP_FILE into $TARGET_DB."
