#!/bin/sh
# Renderiza alertmanager.yml.tmpl a partir do ambiente e sobe o
# Alertmanager com o config renderizado.
#
# Por quê: o Alertmanager v0.28.0 NÃO expande variáveis de ambiente
# no arquivo de configuração (provado com amtool check-config em
# 2026-12-14: ${VAR} e ${VAR:-default} falham na validação). A imagem
# oficial prom/alertmanager:v0.28.0 é Alpine/BusyBox: tem /bin/sh e
# sed, mas NÃO tem envsubst — daí este script POSIX, sem dependência
# nova e sem imagem própria.
#
# Defaults inertes: sem ambiente real, nada notifica de verdade.
# Valores reais (custódia SMTP Marcelo/Safira) entram só por ambiente
# na implantação, nunca neste repositório. O config renderizado vai
# para tmpfs (compose) com modo 0600 e não persiste no volume.
set -eu
umask 077

TEMPLATE="${ALERTMANAGER_TEMPLATE:-/etc/alertmanager/alertmanager.yml.tmpl}"
OUTPUT="${ALERTMANAGER_RENDERED_CONFIG:-/tmp/alertmanager/alertmanager.yml}"

: "${ALERT_SMTP_SMARTHOST:=localhost:1025}"
: "${ALERT_SMTP_FROM:=alertas@birthhub.local}"
: "${ALERT_SMTP_USERNAME:=}"
: "${ALERT_SMTP_PASSWORD:=}"
: "${ALERT_EMAIL_TO:=alertas@birthhub.local}"
: "${CENTRAL_NOTIFICACOES_WEBHOOK_URL:=http://localhost:9/central-notificacoes}"
# TLS por ambiente, padrão seguro: true. false só para relay local explícito.
: "${ALERT_SMTP_REQUIRE_TLS:=true}"
case "$ALERT_SMTP_REQUIRE_TLS" in
  true|false) ;;
  *)
    echo "alertmanager-entrypoint: ALERT_SMTP_REQUIRE_TLS deve ser true ou false" >&2
    exit 1
    ;;
esac

# Quebra de linha num valor quebraria a string YAML entre aspas (e
# poderia injetar config): recusar em vez de renderizar errado.
NL="$(printf '\nX')"
NL="${NL%X}"
for value in "$ALERT_SMTP_SMARTHOST" "$ALERT_SMTP_FROM" \
  "$ALERT_SMTP_USERNAME" "$ALERT_SMTP_PASSWORD" "$ALERT_EMAIL_TO" \
  "$CENTRAL_NOTIFICACOES_WEBHOOK_URL"; do
  case "$value" in
    *"$NL"*)
      echo "alertmanager-entrypoint: valor de ambiente com quebra de linha recusado" >&2
      exit 1
      ;;
  esac
done

# Escapa o valor para string YAML entre aspas duplas (\ e ") e, em
# seguida, para o lado de substituição do sed (\, & e o delimitador |).
escape() {
  printf '%s' "$1" \
    | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g' \
    | sed -e 's/[\\&|]/\\&/g'
}

mkdir -p "$(dirname "$OUTPUT")"
sed \
  -e "s|__ALERT_SMTP_SMARTHOST__|$(escape "$ALERT_SMTP_SMARTHOST")|g" \
  -e "s|__ALERT_SMTP_FROM__|$(escape "$ALERT_SMTP_FROM")|g" \
  -e "s|__ALERT_SMTP_USERNAME__|$(escape "$ALERT_SMTP_USERNAME")|g" \
  -e "s|__ALERT_SMTP_PASSWORD__|$(escape "$ALERT_SMTP_PASSWORD")|g" \
  -e "s|__ALERT_EMAIL_TO__|$(escape "$ALERT_EMAIL_TO")|g" \
  -e "s|__CENTRAL_NOTIFICACOES_WEBHOOK_URL__|$(escape "$CENTRAL_NOTIFICACOES_WEBHOOK_URL")|g" \
  -e "s|__ALERT_SMTP_REQUIRE_TLS__|$ALERT_SMTP_REQUIRE_TLS|g" \
  "$TEMPLATE" > "$OUTPUT.tmp"

if grep -q '__ALERT_\|__CENTRAL_' "$OUTPUT.tmp"; then
  echo "alertmanager-entrypoint: token sem substituição no config renderizado" >&2
  rm -f "$OUTPUT.tmp"
  exit 1
fi

mv "$OUTPUT.tmp" "$OUTPUT"
chmod 600 "$OUTPUT"

# Só renderizar (prova/CI): ALERTMANAGER_RENDER_ONLY=1
if [ "${ALERTMANAGER_RENDER_ONLY:-}" = "1" ]; then
  exit 0
fi

exec /bin/alertmanager --config.file="$OUTPUT" "$@"
