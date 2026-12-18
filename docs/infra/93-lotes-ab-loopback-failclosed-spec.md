# Lotes A/B containers — loopback + fail-closed · especificação executável

- **Líder:** Agente 93 Max (containers/compose). **Origem:** inventário `93-containers-compose-inventario.md` (51 serviços, 7 composes), ordem do Marcelo via Agente 00.
- **Base de leitura:** clone `blueprint-0c-valkey-remo` HEAD `797db223`. **Preparação somente leitura: nenhum gate executado, nenhuma edição no repo, sem push/PR.** Produção NO-GO; isto é stack dev-local.
- **Custo:** R$ 0. **Pré-requisito:** nenhum (independe do Lote C/digest). Lotes A e B podem ir no mesmo PR ou separados; B é o de maior risco de quebra de subida local.

## Decisão central

O compose principal já é o padrão: portas só em `127.0.0.1`, segredo fail-closed (`${VAR:?…}`), sem senha padrão commitada (fechado na Onda 0C para o Valkey). Os Lotes A/B estendem esse padrão aos overlays e testes, **sem trocar produto, imagem, nome de serviço, volume ou porta** — só o bind da porta publicada (A) e a forma de exigir segredo (B). Comunicação container↔container pela rede interna não usa porta publicada, logo loopback não quebra `depends_on` nem URLs internas (`redis:6379`, `postgres:5432`).

**Exceções LAN:** padrão é loopback em tudo. Só vira exceção com decisão expressa do Marcelo registrada no arquivo (comentário ao lado da porta), candidatos plausíveis: `livekit` (7880/7881/7882-udp, cliente WebRTC fora da máquina) e webhook inbound de `n8n`/`chatwoot` (se receber de fora sem túnel). Sem decisão, loopback também neles.

## Lote A — loopback (mecânico)

Prefixar `127.0.0.1:` em toda porta publicada hoje sem bind. Inventário exato na base:

| Arquivo                                    | Serviços/portas a corrigir                                                                                                                                                                                                                                                                       |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `docker-compose.services.yml`              | flowise 3008, open-webui 3009, n8n 5678, temporal 7233, temporal-ui 8088, superset 8089, casdoor 8000, infisical 8200, qdrant 6333+6334, livekit 7880+7881+7882/udp, chatwoot 3005, uptime-kuma 3003, pocketbase 8090, plane-api 8091, plane-frontend 3004, faster-whisper 8001, kokoro-tts 8880 |
| `docker-compose.opensource.yml`            | langfuse-web 3001, otel-collector 4317+4318+9464, alertmanager 9093, prometheus 9090, grafana 3002, temporal 7233, temporal-ui 8233                                                                                                                                                              |
| `docker-compose.postgres-local.yml`        | postgres **5434** (prioridade: banco de dados)                                                                                                                                                                                                                                                   |
| `docker-compose.qdrant.yml`                | qdrant 6333+6334                                                                                                                                                                                                                                                                                 |
| `scripts/test-env/docker-compose.test.yml` | postgres `${BHT_PG_PORT}` e redis `${BHT_REDIS_PORT}` → `127.0.0.1:${…}:…` (bind fixo no compose, sem depender do valor que o envctl gera)                                                                                                                                                       |

Já corretos, não tocar: `docker-compose.yml` inteiro e `tests/setup/docker-compose.pos3-02-test.yml` inteiro.

## Lote B — fail-closed de segredos (atômico por grupo)

Trocar `${VAR:-<padrão commitado>}` por `${VAR:?defina VAR no .env}` **só nas variáveis de segredo**, em todos os consumidores do mesmo grupo no mesmo lote — trocar um lado só quebra a autenticação (lição R3 do Valkey). Valores atuais não são reproduzidos aqui; já estão no histórico Git e devem ser tratados como credenciais conhecidas.

### B1 — Postgres e consumidores (o grupo grande)

Segredos: `POSTGRES_PASSWORD`, `APP_DB_PASSWORD`, `MIGRATOR_DB_PASSWORD`. Ocorrências de fallback hoje:

- `docker-compose.postgres-local.yml`: os três no serviço `postgres`.
- `docker-compose.services.yml`: `APP_DB_PASSWORD` em flowise, n8n, temporal, superset, superset-init, casdoor (`dataSourceName`), infisical (`DB_CONNECTION_URI`), chatwoot, plane-api (`DATABASE_URL`).
- `docker-compose.opensource.yml`: `POSTGRES_PASSWORD` em langfuse-web, langfuse-worker (`DATABASE_URL`) e temporal (`POSTGRES_PWD`) — atenção: aqui o papel é o superusuário, nos services é o papel app; **não unificar as variáveis**, só exigir as duas.
- `scripts/test-env/docker-compose.test.yml` e `tests/setup/docker-compose.pos3-02-test.yml`: os três no `postgres` de teste.

### B2 — demais segredos com padrão

- `MEILI_MASTER_KEY` no pos3 (o principal já é fail-closed; alinhar).
- Harnesses de teste com senha literal no código: `scripts/test-env/envctl.mjs` (CREDS de Postgres/app/migrator com padrão embutido) e `tests/setup/pos3-02-env-harness.mjs` (senhas de papel com padrão). Correção igual à já feita para o Redis nos dois arquivos: gerar efêmera com `randomBytes` quando a env não vier — ambiente de teste não precisa de senha conhecida nem de `.env`.
- `.env.test.example`: remover as senhas literais de exemplo (placeholder, como já feito no `REDIS_URL`).

### Fora do B (manter como está, com motivo)

- Fallbacks não-secretos: nomes de usuário/banco (`POSTGRES_USER`, `POSTGRES_DB`, `FLOWISE_USERNAME`, `N8N_USER`, `GRAFANA_ADMIN_USER`, `MINIO_ROOT_USER`, `LANGFUSE_MINIO_USER`) e `N8N_WEBHOOK_URL`. Usuário conhecido com senha fail-closed é aceitável; exigir tudo só aumenta atrito de subida.
- Integrações opcionais com padrão vazio: `LANGFUSE_PUBLIC_KEY`/`LANGFUSE_SECRET_KEY` (override litellm) e `SLACK_WEBHOOK_URL` — vazio desliga a integração, não é segredo commitado. Fail-closed aqui forçaria configurar Langfuse/Slack para subir a stack.

### `.env.example`

Adicionar as variáveis que passam a ser exigidas e hoje **não estão** no exemplo: `POSTGRES_PASSWORD`, `APP_DB_PASSWORD`, `MIGRATOR_DB_PASSWORD` (vazias, com comentário de que são segredo por ambiente e precisam bater com o volume já inicializado — ver risco abaixo). As demais já existem no exemplo.

## Risco principal do B: volume já inicializado

Senha de papel do Postgres só é aplicada na **primeira inicialização** do volume (`birthhub_pgdata` e equivalentes). Quem já tem volume criado com a senha padrão antiga e preencher o `.env` com senha nova terá: servidor com senha velha, consumidores com senha nova → falha de autenticação em tudo. A especificação exige, no PR e no runbook/comentário do compose, a instrução de migração: ou preencher o `.env` com a senha atual do volume (continuidade, sem ganho de segurança local além de tirar do Git), ou rotacionar de verdade com `ALTER ROLE … PASSWORD` nos três papéis e atualizar o `.env` no mesmo passo. Sem essa instrução, o lote quebra a máquina do Marcelo. O mesmo vale, em menor escala, para qualquer serviço cuja senha inicial já foi gravada em volume (superset, grafana, flowise etc. já são fail-closed hoje, sem mudança).

## Gate executável (teste de hardening estendido)

Estender `tests/unit/ci/docker-hardening.test.ts` (hoje só lê `docker-compose.yml` e o Dockerfile) para os 7 arquivos compose:

1. Toda porta publicada começa com `127.0.0.1:` (exceções só via allowlist explícita no teste, com comentário de decisão — allowlist nasce vazia).
2. Nenhum fallback `${VAR:-…}` em variável cujo nome casa `PASSWORD|SECRET|KEY|PWD` com valor não-vazio, exceto a lista "fora do B" acima, nomeada no teste.
3. Sem isso, os Lotes A/B regridem no próximo serviço adicionado — o teste é o que transforma a decisão em gate, padrão já usado pelo arquivo.

## Passo a passo de execução (quando o 00 autorizar)

1. Branch/worktree próprios; base = main viva conferida no dia.
2. Aplicar A (prefixos) e B (fail-closed por grupo + `.env.example` + harnesses) — diff só de compose/env/teste, nenhuma imagem muda.
3. Estender o teste de hardening (gate acima).
4. Gates abaixo; G4 do Silas no SHA exato; publicação pela regra vigente; merge só com ordem expressa do Marcelo.

## Gates (todos NÃO EXECUTADOS nesta preparação)

- [ ] `docker compose config` válido: principal, principal+services, principal+opensource, postgres-local, qdrant, test-env e pos3 — com `.env` de teste preenchido com valores sintéticos.
- [ ] `docker compose config` **falha** sem `POSTGRES_PASSWORD`/`APP_DB_PASSWORD`/`MIGRATOR_DB_PASSWORD`/`MEILI_MASTER_KEY` (prova do fail-closed, não só leitura).
- [ ] Subida real mínima: postgres-local + um consumidor de cada overlay (ex.: superset ou infisical; langfuse-web) autenticando com a senha do `.env`; porta acessível em `127.0.0.1` e **não** pelo IP da LAN.
- [ ] Harness de teste (envctl/pos3) sobe sem nenhuma senha no ambiente (geração efêmera) e a suíte que o usa passa; skip = não executado.
- [ ] Varredura textual: zero ocorrência das senhas padrão antigas em compose/harness/`.env*.example` (histórico Git e docs de incidente fora do escopo, registrados).
- [ ] Teste de hardening estendido verde; typecheck/lint/build do escopo verdes no SHA.
- [ ] Instrução de migração de volume (risco acima) presente no PR/comentário.

## Rollback

Reverter o diff (sem estado novo): portas voltam a publicar em todas as interfaces e os fallbacks voltam. Se o Marcelo tiver rotacionado as senhas do volume na migração, o rollback do código **não** desfaz a rotação — o `.env` com as senhas novas continua necessário; registrar isso no PR.

## Decisões para o Agente 00/Marcelo

1. Exceções LAN (livekit, webhooks n8n/chatwoot) ou loopback em tudo?
2. Lotes A+B juntos ou A primeiro (mecânico) e B depois (com migração de volume assistida)?
3. Rotacionar de verdade as senhas do volume local ou só tirar do Git mantendo os valores no `.env`?

## Critério de pronto

Diff limitado a compose/`.env.example`/harnesses/teste de hardening, gates executados e verdes no SHA exato (skip = não executado), prova de fail-closed e de não-exposição LAN, instrução de migração registrada, G4 do Silas — e merge só com ordem expressa do Marcelo via 00.

## Revalidação MEFESTO 18/12/2026 (main viva `6bac264e…`)

Spec conferida contra a main viva como preparação: nenhum lote foi executado nesta revalidação e nenhuma porta/fallback foi alterado. **Dedup:** inventário de fontes de segredo e spec Infisical são do #895; tiers de custódia do #917. Execução dos lotes exige despacho e gates próprios.
