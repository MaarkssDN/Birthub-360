# PARECER 09-SILAS — ONDA-033 (Docker Hardening: Segredos Fail-Closed & TLS Runtime)

- **Data:** 2026-11-29
- **Auditor:** Agente 09 (Silas) — Auditor Independente e Gate Final
- **Branch / Commit auditado:** `onda-033-docker-hardening` @ `257428c5d2`

## Veredito

**APROVADO_COM_RESSALVAS** — elimina segredos default `change-this-*` nos composes e remove chave privada TLS de build-time da imagem Postgres (PEND-185).

## Evidências Verificadas no Diff (`257428c5d2`)

| Item | Arquivo | Verificação |
| :--- | :--- | :--- |
| Segredos fail-closed | `docker-compose.opensource.yml`, `docker-compose.services.yml` | Todos os segredos de serviços (`LANGFUSE_*`, `CLICKHOUSE_PASSWORD`, `MINIO`, `GRAFANA_ADMIN_PASSWORD`, `FLOWISE_*`, `LITELLM_MASTER_KEY`, `OPENWEBUI_SECRET`, `N8N_*`, `SUPERSET_*`, `INFISICAL_*`, `CHATWOOT`, `PLANE_SECRET_KEY`, `LIVEKIT_*`) convertidos para `${VAR:?defina ... no .env}`. Zero ocorrências de `change-this-*` restantes nos composes. |
| Template `.env.example` | `.env.example` | Placeholders `CHANGE_ME_*` e instruções de geração com `openssl rand -hex 32`. |
| TLS Postgres em runtime | `docker/postgres/Dockerfile` + `docker/postgres/docker-entrypoint-tls.sh` | Remove `openssl req` do `Dockerfile`; entrypoint wrapper gera `server.crt`/`server.key` em `/etc/postgresql/tls` (fora de `PGDATA`, evitando aborto de `initdb`) com `chmod 600` e delega via `exec docker-entrypoint.sh "$@"`. |
| Contexto de build | `docker-compose.postgres-local.yml:22-23` | Comentário atualizado para `context: docker/postgres` / `dockerfile: Dockerfile`. |

## Ressalvas (Não-Bloqueantes)

1. **Validação dinâmica:** `docker compose config` e `docker build` não foram executados nesta sessão; validar no ambiente Docker/CI com `.env` populado.
2. **Credenciais dev-local:** `POSTGRES_USER/PASSWORD`, `APP_DB_PASSWORD` e `REDIS_PASSWORD` mantêm defaults `prospector_*` em composes locais, conforme política documentada no cabeçalho de `docker-compose.services.yml`.
