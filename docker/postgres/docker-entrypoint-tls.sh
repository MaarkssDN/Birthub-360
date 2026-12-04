#!/bin/sh
# Wrapper de entrypoint para a imagem docker/postgres (pgvector + PostGIS + TLS).
#
# PEND-185 / ONDA-033: o certificado TLS autoassinado NÃO é mais gerado em build time
# (a chave privada vazava dentro da imagem em push/export). Aqui ele é gerado em
# runtime, na primeira inicialização do container, se ausente.
#
# Local padrão: /etc/postgresql/tls — mesmo caminho que o build antigo usava, então
# qualquer ssl_cert_file/ssl_key_file já configurado continua válido. O diretório vive
# na camada gravável do container: sobrevive a `docker restart`, mas é REGERADO se o
# container for recriado (`compose up` após `down`, `docker rm`). Isso é aceitável
# porque os clientes usam sslmode=require (cifra sem validar CA) — um certificado
# autoassinado novo não quebra conexões.
#
# NÃO gerar dentro de PGDATA: o docker-entrypoint.sh oficial exige PGDATA vazio para
# rodar initdb na primeira inicialização — um subdiretório tls/ ali tornaria o
# diretório "não vazio" e abortaria o bootstrap (verificado em smoke test ONDA-033).
#
# Para persistir o par cert/chave entre recriações, monte um volume em
# /etc/postgresql/tls ou aponte POSTGRES_TLS_DIR para um caminho montado.
# Clientes continuam usando sslmode=require (certificado autoassinado,
# CN=birthhub-postgres).
set -eu

TLS_DIR="${POSTGRES_TLS_DIR:-/etc/postgresql/tls}"

if [ ! -s "$TLS_DIR/server.crt" ] || [ ! -s "$TLS_DIR/server.key" ]; then
    mkdir -p "$TLS_DIR"
    openssl req -x509 -newkey rsa:2048 -nodes -days 3650 \
        -subj "/CN=birthhub-postgres" \
        -keyout "$TLS_DIR/server.key" \
        -out "$TLS_DIR/server.crt"
    chown postgres:postgres "$TLS_DIR/server.key" "$TLS_DIR/server.crt"
    chmod 600 "$TLS_DIR/server.key"
    chmod 644 "$TLS_DIR/server.crt"
fi

exec docker-entrypoint.sh "$@"
