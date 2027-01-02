#!/usr/bin/env bash
# Cria o .env com segredos novos, no próprio servidor. Nunca sobrescreve um .env existente.
set -euo pipefail
cd "$(dirname "$0")"

if [ -e .env ]; then
  echo "Já existe um .env; nada foi alterado." >&2
  exit 1
fi

umask 077
# Senhas em hexadecimal: entram em URLs sem precisar de escape.
segredo_hex() { openssl rand -hex 32; }
chave_base64() { openssl rand -base64 32; }

tmp=$(mktemp .env.XXXXXX)
trap 'rm -f "$tmp"' EXIT
while IFS= read -r linha; do
  case "$linha" in
    POSTGRES_PASSWORD=|APP_DB_PASSWORD=|MIGRATOR_DB_PASSWORD=|REDIS_PASSWORD=|MEILI_MASTER_KEY=)
      printf '%s%s\n' "$linha" "$(segredo_hex)" ;;
    BETTER_AUTH_SECRET=|CREDENTIALS_ENCRYPTION_KEY=|PII_BLIND_INDEX_KEY=)
      printf '%s%s\n' "$linha" "$(chave_base64)" ;;
    *) printf '%s\n' "$linha" ;;
  esac
done < env.example > "$tmp"

# Fail-closed: segredo conhecido vazio no resultado (ex.: variável nova no
# env.example sem entrar no case acima) aborta sem criar .env pela metade.
if grep -Eq '^[A-Z][A-Z0-9_]*(_PASSWORD|_SECRET|_KEY)=$' "$tmp"; then
  echo "Segredo vazio no .env gerado; nada foi criado. Confira env.example e gerar-env.sh." >&2
  exit 1
fi

chmod 600 "$tmp"
mv "$tmp" .env
trap - EXIT

echo "Antes de subir: troque APP_IMAGE no .env pela tag do SHA aprovado (não use latest)."
echo ".env criado. Guarde uma cópia fora do servidor: sem as chaves, dados cifrados não se recuperam."
