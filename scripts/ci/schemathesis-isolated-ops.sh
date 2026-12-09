#!/usr/bin/env bash
# Fuzz, uma operação por vez e cada uma com usuário/sessão DESCARTÁVEL PRÓPRIOS, das operações
# que por desenho destroem ou degradam a sessão usada pela rodada principal do Schemathesis
# (Agente 94, PR #567). A rodada principal as exclui (ver api-schema-fuzz.yml).
#
#   POST   /auth/sign-out                 encerra a sessão corrente
#   DELETE /auth-extra/sessions/{id}      revoga sessões do usuário
#   POST   /team/{id}/reset-password      apaga TODAS as sessões do alvo; auto-reset é permitido
#                                         (team.service.ts) e o fuzz recebe o id do próprio usuário
#   PUT    /team/{memberId}/role          o usuário ADMIN pode se rebaixar e passar a só receber 403
#
# Mesmos checks (default) e mesmo gate de severidade da rodada principal (schemathesis-gate.py:
# ST201/ST202/ST103 só reportam; o resto bloqueia). Todas as operações rodam antes de reportar.
# Relatórios JSON por operação em $REPORT_DIR (publicados como artefato).
#
# Env obrigatórias: BASE_URL, API_BASE_URL, RUN_TAG, EXAMPLES, MAX_TIME
set -uo pipefail

ST=".venv-schemathesis/bin/schemathesis"
CONFIG="scripts/ci/schemathesis-fuzz.toml"
OPS=(
  "/auth/sign-out"
  "/auth-extra/sessions/{id}"
  "/team/{id}/reset-password"
  "/team/{memberId}/role"
)

: "${BASE_URL:?}" "${API_BASE_URL:?}" "${RUN_TAG:?}" "${EXAMPLES:?}" "${MAX_TIME:?}"

provision_session_value() { # $1 = índice da operação; imprime só o valor do cookie de sessão
  local email="schemathesis-iso-${RUN_TAG}-$1@birthhub360.com.br"
  local password="SchemathesisIso-${RUN_TAG}-$1Aa1"
  local code
  code=$(curl -sS -o /dev/null -w '%{http_code}' -X POST "$BASE_URL/api/auth/sign-up/email" \
    -H "Content-Type: application/json" -H "Origin: $BASE_URL" \
    --data "{\"name\":\"Schemathesis CI iso $1\",\"email\":\"$email\",\"password\":\"$password\"}") || return 1
  [ "$code" = "200" ] || { echo "sign-up falhou (HTTP $code)" >&2; return 1; }
  curl -sS -D - -o /dev/null -X POST "$BASE_URL/api/auth/sign-in/email" \
    -H "Content-Type: application/json" -H "Origin: $BASE_URL" \
    --data "{\"email\":\"$email\",\"password\":\"$password\"}" \
    | tr -d '\r' \
    | sed -n 's/^[Ss]et-[Cc]ookie: [^=]*session_token=\([^;]*\).*/\1/p' \
    | head -n 1
}

REPORT_DIR="${REPORT_DIR:-schemathesis-report}"
mkdir -p "$REPORT_DIR"
failed=0
for i in "${!OPS[@]}"; do
  op="${OPS[$i]}"
  echo "::group::Schemathesis isolado: $op (usuário/sessão próprios)"
  value=$(provision_session_value "$i")
  if [ -z "$value" ]; then
    echo "::error::não foi possível provisionar sessão para $op"
    failed=1
    echo "::endgroup::"
    continue
  fi
  echo "::add-mask::$value"
  if ! ST_SESSION_VALUE="$value" "$ST" --config-file "$CONFIG" run docs/openapi.yaml \
    -u "$API_BASE_URL" \
    -H "Origin: http://127.0.0.1:3000" \
    -H "Referer: http://127.0.0.1:3000/" \
    --include-path "$op" \
    --max-time "$MAX_TIME" \
    -n "$EXAMPLES" \
    -w 1 \
    --report json \
    --report-json-path "$REPORT_DIR/$i.json"; then
    : # exit 1 = há findings; o gate de severidade decide abaixo (ST201/ST202/ST103 só reportam)
  fi
  python3 scripts/ci/schemathesis-gate.py "$REPORT_DIR/$i.json" || {
    echo "::error::Schemathesis reprovou $op"
    failed=1
  }
  echo "::endgroup::"
done
exit "$failed"
