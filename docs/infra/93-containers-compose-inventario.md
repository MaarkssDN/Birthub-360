# Inventário containers/compose fora da Onda 0C — Agente 93 Max

- **Base de leitura:** clone `blueprint-0c-valkey-remo` HEAD `797db223` (já com digest Valkey pinado e launch.json limpo), somente leitura, parse YAML dos 7 arquivos compose. Nenhum gate executado, nenhum container subido, nenhum valor de segredo reproduzido (só nomes de variáveis).
- **Escopo:** 51 entradas de serviço nos 7 arquivos (com duplicidades entre overlays: temporal, qdrant e litellm aparecem em mais de um arquivo). O serviço `redis`/Valkey da Onda 0C entra só como referência de padrão.
- \* fallback segredo = variável de ambiente com padrão embutido (`${VAR:-...}`) cujo nome indica segredo/URI com credencial.

## Achados priorizados (dívida para Ondas 1–3)

1. **Portas publicadas em todas as interfaces (LAN) fora do compose principal.** O principal e o pos3 são loopback-only (padrão correto, comentado no arquivo). Já `docker-compose.services.yml` (todos os serviços com porta), `docker-compose.opensource.yml` (langfuse-web, otel-collector, alertmanager, prometheus, grafana, temporal/temporal-ui), `docker-compose.postgres-local.yml` (**Postgres em 5434 sem loopback**) e `docker-compose.qdrant.yml` publicam sem `127.0.0.1:`. Se a stack é dev-local, é exposição desnecessária da mesma classe que o principal já corrigiu. Correção mecânica e barata: prefixar `127.0.0.1:` — decisão do 00/Marcelo se algum serviço precisa ser alcançável da LAN (ex.: livekit/WebRTC e webhook do n8n/chatwoot podem ter motivo; registrar exceção por serviço em vez de padrão aberto).
2. **Senha padrão commitada é padrão da casa, não só do Redis.** Fallbacks de segredo em flowise, n8n, temporal, superset(+init), casdoor (`dataSourceName`), infisical (`DB_CONNECTION_URI`), chatwoot, plane-api e nos três Postgres (local/test/pos3), além de `DATABASE_URL` com credencial em langfuse-web/worker. A Onda 0C fechou o Redis; o restante pede o mesmo lote atômico fail-closed (`:?`) por arquivo, coordenado com quem consome (ex.: trocar a senha do Postgres local exige trocar todos os consumidores no mesmo lote, igual ao R3 do Valkey). Valores já no histórico Git = credenciais conhecidas.
3. **Tags móveis sem digest:** `open-webui:main`, `langfuse:3`/`langfuse-worker:3`, `clickhouse:25.8-alpine`, `pgvector:pg17` (test-env), `grafana/k6:latest`, `alpine:3.21` (init, sem digest), `getmeili/meilisearch:v1.6` e `elestio/minio:latest`/`litellm:main-stable` estão salvos pelo digest pinado. A maioria dos demais serviços usa tag semver exata sem digest — reproduzível na prática, mas sem a garantia do pin que o principal adota (redis/meili/minio/litellm/valkey). Priorizar digest nos serviços com volume/dado; tools one-shot (k6/zap/trivy) por último.
4. **Healthcheck ausente** em serviços long-lived: open-webui, temporal+ui (services), casdoor, infisical, livekit, chatwoot, plane-api/frontend, faster-whisper, kokoro-tts, otel/tempo/loki/alertmanager/prometheus/grafana. Sem health, `depends_on: service_healthy` não é opção e subida de overlay vira tentativa-e-erro. One-shots (minio-init, k6, zap, trivy) não precisam.
5. **Hardening uniforme parcial:** `no-new-privileges` presente em quase tudo (exceções: tools k6/zap/trivy e o override litellm do opensource, que herda do principal no merge). Nenhum serviço define `user:`, `cap_drop:` ou `read_only:` — paridade atual é só no-new-privileges; endurecer além disso é onda própria com prova por serviço (vários escrevem em volume como root).
6. **Duplicidades entre overlays:** temporal (services × opensource, portas 8088 × 8233 na UI), qdrant (services × arquivo próprio, mesmo volume `birthhub_qdrant_data`) e litellm (principal × override opensource). Subir overlays combinados sem saber disso gera conflito de porta/container. Documentar a combinação suportada ou consolidar — decisão do 00.
7. **Test-env publica porta via variável do envctl** (`${BHT_PG_PORT}`/`${BHT_REDIS_PORT}` sem bind): o bind final depende do valor gerado; se for só o número, publica em todas as interfaces durante o teste. Fixar `127.0.0.1:` no compose de teste fecha sem depender do envctl.

## Tabela por arquivo

## docker-compose.yml

| serviço | imagem | pin | porta | volume | health | no-new-priv | fallback segredo* |
|---|---|---|---|---|---|---|---|
| redis | `valkey/valkey:8.1.13-alpine@sha256:bed06242130285d540e3ab29a3a4128b72a05aeef0753d89320d5c1bd9a3998f` | digest | loopback | birthhub_redisdata | sim | sim | — |
| meilisearch | `getmeili/meilisearch:v1.6@sha256:634e83ffe5bad15239fa26bd04d06bccb84a1f2f06ad8a35135b510711348792` | digest | loopback | birthhub_meilidata | sim | sim | — |
| minio | `elestio/minio:latest@sha256:25348a257f1ece1b192f25f6cd9854618fa86422ac87b494b5d4e629c556d4bd` | digest | loopback | birthhub_miniodata | sim | sim | — |
| minio-init | `alpine:3.21` | tag móvel (3.21) | sem porta | — | não | sim | — |
| litellm | `ghcr.io/berriai/litellm:main-stable@sha256:1050d2c9ca58399de9cd51df6eb503812af697717f54d2f08c1c30589c75e1f7` | digest | loopback | ./litellm-config.yaml | sim | sim | — |
| ollama | `ollama/ollama:0.40.18` | tag exata | loopback | birthhub_ollamadata | sim | sim | — |

## docker-compose.services.yml

| serviço | imagem | pin | porta | volume | health | no-new-priv | fallback segredo* |
|---|---|---|---|---|---|---|---|
| flowise | `flowiseai/flowise:3.1.4` | tag exata | TODAS interfaces | birthhub_flowise_data | sim | sim | DATABASE_PASSWORD |
| open-webui | `ghcr.io/open-webui/open-webui:main` | tag móvel (main) | TODAS interfaces | birthhub_openwebui_data | não | sim | — |
| n8n | `n8nio/n8n:2.49.8` | tag exata | TODAS interfaces | birthhub_n8n_data | sim | sim | DB_POSTGRESDB_PASSWORD, WEBHOOK_URL |
| temporal | `temporalio/auto-setup:1.24.2` | tag exata | TODAS interfaces | — | não | sim | POSTGRES_PWD |
| temporal-ui | `temporalio/ui:2.30.0` | tag exata | TODAS interfaces | — | não | sim | — |
| superset | `apache/superset:6.1.0` | tag exata | TODAS interfaces | birthhub_superset_data | sim | sim | DATABASE_PASSWORD |
| superset-init | `apache/superset:6.1.0` | tag exata | sem porta | birthhub_superset_data | não | sim | DATABASE_PASSWORD |
| casdoor | `casbin/casdoor:v4.30.0` | tag exata | TODAS interfaces | — | não | sim | dataSourceName |
| infisical | `infisical/infisical:v0.146.0-postgres` | tag exata | TODAS interfaces | — | não | sim | DB_CONNECTION_URI |
| qdrant | `qdrant/qdrant:v1.20.2` | tag exata | TODAS interfaces | birthhub_qdrant_data | sim | sim | — |
| livekit | `livekit/livekit-server:v1.13.11` | tag exata | TODAS interfaces | — | não | sim | — |
| chatwoot | `chatwoot/chatwoot:v4.20.1` | tag exata | TODAS interfaces | birthhub_chatwoot_data | não | sim | POSTGRES_PASSWORD |
| uptime-kuma | `louislam/uptime-kuma:2.5.12` | tag exata | TODAS interfaces | birthhub_uptime_kuma_data | sim | sim | — |
| pocketbase | `ghcr.io/muchobien/pocketbase:0.42.3` | tag exata | TODAS interfaces | birthhub_pocketbase_data | sim | sim | — |
| plane-api | `makeplane/plane-backend:v1.5.0` | tag exata | TODAS interfaces | — | não | sim | DATABASE_URL |
| plane-frontend | `makeplane/plane-frontend:v1.5.0` | tag exata | TODAS interfaces | — | não | sim | — |
| faster-whisper | `fedirz/faster-whisper-server:0.6.0-rc.3-cpu` | tag móvel (0.6.0-rc.3-cpu) | TODAS interfaces | birthhub_whisper_cache | não | sim | — |
| kokoro-tts | `ghcr.io/remsky/kokoro-fastapi-cpu:v0.2.1` | tag exata | TODAS interfaces | — | não | sim | — |

## docker-compose.opensource.yml

| serviço | imagem | pin | porta | volume | health | no-new-priv | fallback segredo* |
|---|---|---|---|---|---|---|---|
| litellm | `—` | — (override) | sem porta | — | não | não | LANGFUSE_PUBLIC_KEY, LANGFUSE_SECRET_KEY |
| langfuse-web | `langfuse/langfuse:3` | tag móvel (3) | TODAS interfaces | — | sim | sim | DATABASE_URL, LANGFUSE_S3_EVENT_UPLOAD_ACCESS_KEY_ID |
| langfuse-worker | `langfuse/langfuse-worker:3` | tag móvel (3) | sem porta | — | sim | sim | DATABASE_URL, LANGFUSE_S3_EVENT_UPLOAD_ACCESS_KEY_ID |
| clickhouse | `clickhouse/clickhouse-server:25.8-alpine` | tag móvel (25.8-alpine) | sem porta | clickhouse_data, clickhouse_logs | sim | sim | — |
| langfuse-minio | `elestio/minio:latest@sha256:25348a257f1ece1b192f25f6cd9854618fa86422ac87b494b5d4e629c556d4bd` | digest | sem porta | langfuse_minio_data | sim | sim | — |
| langfuse-minio-init | `alpine:3.21` | tag móvel (3.21) | sem porta | — | não | sim | — |
| otel-collector | `otel/opentelemetry-collector-contrib:0.136.0` | tag exata | TODAS interfaces | ./infrastructure/observability/otel-collector.yml | não | sim | — |
| tempo | `grafana/tempo:2.8.2` | tag exata | sem porta | ./infrastructure/observability/tempo.yml, tempo_data | não | sim | — |
| loki | `grafana/loki:3.5.5` | tag exata | sem porta | ./infrastructure/observability/loki.yml, loki_data | não | sim | — |
| alertmanager | `prom/alertmanager:v0.28.0` | tag exata | TODAS interfaces | ./infrastructure/observability/alertmanager.yml | não | sim | SLACK_WEBHOOK_URL |
| prometheus | `prom/prometheus:v3.5.0` | tag exata | TODAS interfaces | ./infrastructure/observability/prometheus.yml, prometheus_data | não | sim | — |
| grafana | `grafana/grafana-oss:12.1.1` | tag exata | TODAS interfaces | grafana_data, ./infrastructure/observability/grafana-datasources.yml | não | sim | GF_SECURITY_ADMIN_USER |
| temporal | `temporalio/auto-setup:1.24.2` | tag exata | TODAS interfaces | — | sim | sim | POSTGRES_PWD |
| temporal-admin-tools | `temporalio/admin-tools:1.24.2-tctl-1.18.1-cli-1.0.0` | tag exata | sem porta | — | não | sim | — |
| temporal-ui | `temporalio/ui:2.30.0` | tag exata | TODAS interfaces | — | não | sim | — |
| k6 | `grafana/k6:2.4.0` | tag exata | sem porta | ./tests/load/k6-api.js | não | não | — |
| k6-crm | `grafana/k6:2.4.0` | tag exata | sem porta | ./tests/load/k6-crm-authenticated.js | não | não | — |
| k6-analytics | `grafana/k6:latest` | tag móvel (latest) | sem porta | ./tests/load/k6-analytics-commercial-intelligence.js | não | não | — |
| zap | `ghcr.io/zaproxy/zaproxy:2.16.0` | tag exata | sem porta | ./reports | não | não | — |
| trivy | `aquasec/trivy:0.76.2` | tag exata | sem porta | . | não | não | — |

## docker-compose.postgres-local.yml

| serviço | imagem | pin | porta | volume | health | no-new-priv | fallback segredo* |
|---|---|---|---|---|---|---|---|
| postgres | `pgvector/pgvector:0.8.7-pg17` | tag exata | TODAS interfaces | birthhub_pgdata, ./scripts/db/create-app-role.sql, ./scripts/db/docker-init.sh, ./scripts/db/02-enable-extensions.sql, ./scripts/db/03-create-langfuse-db.sql | sim | sim | POSTGRES_PASSWORD, APP_DB_PASSWORD, MIGRATOR_DB_PASSWORD |

## docker-compose.qdrant.yml

| serviço | imagem | pin | porta | volume | health | no-new-priv | fallback segredo* |
|---|---|---|---|---|---|---|---|
| qdrant | `qdrant/qdrant:v1.20.2` | tag exata | TODAS interfaces | birthhub_qdrant_data | sim | sim | — |

## scripts/test-env/docker-compose.test.yml

| serviço | imagem | pin | porta | volume | health | no-new-priv | fallback segredo* |
|---|---|---|---|---|---|---|---|
| postgres | `pgvector/pgvector:pg17` | tag móvel (pg17) | var envctl | pgdata, ../../scripts/db/create-app-role.sql, ../../scripts/db/docker-init.sh, ../../scripts/db/02-enable-extensions.sql, ../../scripts/db/03-create-langfuse-db.sql | sim | sim | POSTGRES_PASSWORD, APP_DB_PASSWORD, MIGRATOR_DB_PASSWORD |
| redis | `valkey/valkey:8.1.13-alpine@sha256:bed06242130285d540e3ab29a3a4128b72a05aeef0753d89320d5c1bd9a3998f` | digest | var envctl | redisdata | sim | sim | — |

## tests/setup/docker-compose.pos3-02-test.yml

| serviço | imagem | pin | porta | volume | health | no-new-priv | fallback segredo* |
|---|---|---|---|---|---|---|---|
| postgres | `pgvector/pgvector:pg17@sha256:b513c48566e4777cd3370451400000c78eda6a08131d68f4c31d4a76f27bd8fd` | digest | loopback | pos3_02_pgdata, ../../scripts/db/create-app-role.sql, ../../scripts/db/docker-init.sh | sim | sim | POSTGRES_PASSWORD, APP_DB_PASSWORD, MIGRATOR_DB_PASSWORD |
| redis | `valkey/valkey:8.1.13-alpine@sha256:bed06242130285d540e3ab29a3a4128b72a05aeef0753d89320d5c1bd9a3998f` | digest | loopback | pos3_02_redisdata | sim | sim | — |
| meilisearch | `getmeili/meilisearch:v1.6@sha256:634e83ffe5bad15239fa26bd04d06bccb84a1f2f06ad8a35135b510711348792` | digest | loopback | pos3_02_meilidata | sim | sim | MEILI_MASTER_KEY |

## Recomendação de lote (para o 00 priorizar)

- **Lote A (mecânico, baixo risco):** loopback em services/opensource/postgres-local/qdrant/test-env, com exceções registradas (livekit, webhooks). Gate: `docker compose config` nos overlays + subida de um consumidor.
- **Lote B (segredo, atômico por arquivo):** fail-closed nos fallbacks do item 2, começando pelo Postgres local + consumidores. Gate: varredura textual zero fallback de segredo + subida local com `.env` preenchido.
- **Lote C (pin):** digest nos serviços com volume e nas tags móveis do item 3. Precisa registry/Docker para obter digest — mesmo gargalo da Onda 0C.
- Healthchecks (item 4) e consolidação de duplicidades (item 6) ficam para decisão de escopo do 00/Marcelo; produção segue NO-GO.
