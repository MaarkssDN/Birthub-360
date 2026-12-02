FROM pgvector/pgvector:pg17

# openssl: necessário em RUNTIME para o entrypoint wrapper gerar o certificado TLS
# autoassinado na primeira inicialização (ver docker-entrypoint-tls.sh). A chave
# privada NÃO é mais gerada em build time — não viaja dentro da imagem (PEND-185).
# Suporte a pgvector + PostGIS 3 com TLS autoassinado para ambientes de infraestrutura local/auxiliar.
# Clientes usam `sslmode=require` (cifra o canal sem verificar CA), já que o certificado
# é autoassinado e gerado por container/volume.
RUN apt-get update \
    && apt-get install --yes --no-install-recommends postgresql-17-postgis-3 openssl \
    && rm -rf /var/lib/apt/lists/*

# Contexto de build esperado: docker/postgres/ (o .dockerignore da raiz exclui docker/**
# do contexto da imagem da aplicação — ver docker-compose.postgres-local.yml).
COPY --chmod=755 docker-entrypoint-tls.sh /usr/local/bin/docker-entrypoint-tls.sh

ENTRYPOINT ["docker-entrypoint-tls.sh"]
