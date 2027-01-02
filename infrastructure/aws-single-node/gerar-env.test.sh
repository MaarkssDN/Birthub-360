#!/usr/bin/env bash
# Teste do gerar-env.sh em diretório temporário (não toca no .env real).
# Uso: bash gerar-env.test.sh   (exit 0 = passou)
set -euo pipefail
cd "$(dirname "$0")"

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cp gerar-env.sh env.example "$tmp/"

# 1) caminho feliz: cria .env 600, sem segredo conhecido vazio
(cd "$tmp" && bash gerar-env.sh >/dev/null)
[ -f "$tmp/.env" ]
[ "$(stat -c '%a' "$tmp/.env")" = "600" ]
! grep -Eq '^(POSTGRES_PASSWORD|APP_DB_PASSWORD|MIGRATOR_DB_PASSWORD|REDIS_PASSWORD|BETTER_AUTH_SECRET|CREDENTIALS_ENCRYPTION_KEY|PII_BLIND_INDEX_KEY|MEILI_MASTER_KEY)=$' "$tmp/.env"
# senhas hexadecimais de 64 chars (entram em URL sem escape)
grep -Eq '^POSTGRES_PASSWORD=[0-9a-f]{64}$' "$tmp/.env"
grep -Eq '^APP_DB_PASSWORD=[0-9a-f]{64}$' "$tmp/.env"
# segredos distintos entre si
[ "$(grep '^POSTGRES_PASSWORD=' "$tmp/.env")" != "$(grep '^APP_DB_PASSWORD=' "$tmp/.env")" ]

# 2) nunca sobrescreve .env existente
if (cd "$tmp" && bash gerar-env.sh >/dev/null 2>&1); then
  echo "FALHOU: sobrescreveu .env existente" >&2; exit 1
fi

# 3) fail-closed: segredo novo vazio no env.example aborta sem criar .env
rm "$tmp/.env"
printf 'NOVO_SEGREDO_KEY=\n' >> "$tmp/env.example"
# (variável nova que o case do gerar-env ainda não conhece/preenche)
if (cd "$tmp" && bash gerar-env.sh >/dev/null 2>&1); then
  echo "FALHOU: aceitou segredo vazio" >&2; exit 1
fi
[ ! -e "$tmp/.env" ]

echo "gerar-env.test.sh: OK (3 cenários)"
