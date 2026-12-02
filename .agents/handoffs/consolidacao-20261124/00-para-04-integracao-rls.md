De: 00 — Astra
Para: 04 — Téo (Testes de Integração e Contratos)
Onda: Consolidação DEM-20261123-001 (pós-Onda 3)
Status: em-andamento (diagnóstico concluído; execução do gate depende de ambiente autorizado/CI — ver Resolução)
Status: aberto
Prioridade: bloqueador para RELEASE_APPROVED (não para integração local)
Bloqueador-ref: gates de integração/RLS não executados na Onda 2 e Onda 3
Sprint destino: ciclo imediato

## Problema

Os gates `npm run test:integration` (suíte vitest.integration com Postgres real + RLS) e verificações de tenancy não foram executados sobre os SHAs combinados `a81c63ccc` (Onda 2) nem sobre o candidato de consolidação Onda 3. Causa: ambiente local sem Docker utilizável (daemon remoto TCP 2375 indisponível/proibido) e Postgres 127.0.0.1:5432 recusando conexão.

As alterações do Agente 04 na Onda 2 (timeouts 120s, ordem de deleção FK, `prospecting-rls`) e as entregas da Onda 3 que tocam tenancy/RLS (10, 13, 21, 43, 44, 50, 96, 97) **não têm evidência de integração** — apenas unitários e typecheck.

## Arquivo(s) envolvido(s)

- `tests/integration/**` (propriedade Agente 04)
- `vitest.integration.config.ts`, `scripts/test/prepare-integration-env.js`
- Candidato: `integracao/consolidacao-dem20261123-candidato` @ `c6433d089` (ou SHA mais recente da linha global)

## Evidência

- Onda 2: `test:integration` não executado — Postgres indisponível; unit/build/typecheck/lint/architecture verdes.
- Onda 3 (registro `.agents/runs/REGISTRO_GLOBAL_100_AGENTES_20261124.md`): testes de integração `cadenceRun.worker`/`cadence-*.routes` não executáveis por ausência de Postgres (`:5434`) e Redis (`:6379`) — limitação de ambiente já registrada.

## Alteração necessária

1. Provisionar ambiente autorizado com Docker (daemon local ou remoto autorizado — NUNCA TCP 2375) e Postgres/Redis/Meilisearch de teste.
2. Executar `npm run test:integration` completo sobre o SHA candidato consolidado; capturar falhas reais vs flakes.
3. Executar verificações RLS/tenancy (`scripts/security/*rls-coverage.ts` ou equivalente) e `npm run setup:db:check`.
4. Se falhas aparecerem: reproduzir isoladamente, classificar (regressão vs ambiente vs pré-existente com evidência de baseline), e abrir handoffs por domínio.
5. Registrar resultados em `.agents/runs/` com SHAs e comandos exatos.

## Teste esperado

- `npm run test:integration` com resultado explícito (pass/fail por arquivo) sobre o SHA candidato.
- Zero falhas atribuíveis às entregas das Ondas 2 e 3, ou handoffs corretivos abertos por achado.

## Contexto adicional

- Procedimento completo documentado em `tests/AGENTS.md` §"Procedimento reproduzível" — inclui trava `assertTestDatabaseSafety` (sufixo `_test` obrigatório) e containers compartilhados `birthhub_postgres/redis/meilisearch`.
- Se o ambiente Docker não estiver disponível neste host, coordenar com Agente 10 (Infra/SRE) ou executar via CI — não declarar gate verde sem execução real.

## Resolução (Agente 04 — Téo, 2026-11-24, host Windows `D:\Github\Birthub-360` @ `051e924852`)

### Diagnóstico do ambiente (evidências reais)

1. **Docker inutilizável neste host — confirmado em 3 frentes:**
   - `docker version` / `docker compose version` → `Permission denied` no Git Bash e, via `cmd //c`, erro do Windows: *"'...\WinGet\...\docker.exe' foi bloqueado pela política do Device Guard da sua organização."* O binário existe (`C:\Users\Marcelo\AppData\Local\Microsoft\WinGet\Packages\Docker.DockerCLI_...\docker.exe`) mas a política corporativa (WDAC/Device Guard) impede a execução — não é falta de daemon, é bloqueio de binário.
   - Sem `DOCKER_HOST` no ambiente; não há daemon local nem remoto autorizado (TCP 2375 permanece proibido pelo handoff).
   - `wsl -l -v` → "Subsistema do Windows para Linux não tem distribuições instaladas" — não há rota Linux/ dockerd alternativa.
   - `podman`, `psql`, `pg_ctl` não existem no PATH; `C:\Program Files\PostgreSQL` inexistente; nenhum serviço Postgres/Redis/Meilisearch registrado.
2. **Portas de teste recusando conexão** (probe TCP real via `node:net`): `5432`, `5433`, `5434`, `6379` → `ECONNREFUSED` em `127.0.0.1`.
3. **`npm run test:integration` falha no pretest** (`scripts/test/prepare-integration-env.js`): saída `Falha ao consultar containers pelo Docker CLI.` → exit 1. O script nunca chega a subir `birthhub_postgres/redis/meilisearch` porque o Docker CLI não executa.
4. **`prisma migrate deploy` (via `npx dotenv-cli -e .env.test`)**: `P1001: Can't reach database server at localhost:5434` — confirma ausência de Postgres.
5. **Execução direta do vitest** (`npx dotenv-cli -e .env.test -- npx vitest run -c vitest.integration.config.ts --no-file-parallelism`, sem pretest): suíte iniciou (RUN v4.1.12), mas **todos os testes observados saíram `skipped`** (ex.: `document-signature.routes.test.ts` 9/9 skipped, `rls-coverage.test.ts` 6/6 skipped, `tenant-isolation-db001.test.ts` 3/3 skipped, `tool-bindings.evidence.test.ts` 87/87 skipped) com logs contínuos de `Redis connection error ECONNREFUSED 127.0.0.1:6379` e reconnect agendado. Execução interrompida após ~7 min (112 arquivos em `tests/integration/`, serial) — **não é evidência de gate**, é evidência de indisponibilidade total de dependências. `.env.test` aponta `localhost:5434/prospectordb_test` e `redis://localhost:6379/1`.

### Conclusão

O bloqueio relatado no handoff **persiste e foi reconfirmado**: não há caminho local para provisionar Postgres+pgvector+RLS, Redis e Meilisearch neste host (Docker bloqueado por Device Guard, sem WSL, sem Postgres nativo). **Nenhum teste de integração foi efetivamente executado** — registrar verde aqui seria falso. Nenhum arquivo de teste precisou de correção: o harness (`prepare-integration-env.js`, trava `assertTestDatabaseSafety`, skip-on-unavailable) comportou-se corretamente ao recusar/falhar de forma explícita.

### Plano de execução recomendado (fora deste host)

1. **Via CI (preferencial, zero provisionamento local):** `.github/workflows/ci.yml` já sobe `pgvector/pgvector:pg16` (porta 5434), `redis:7-alpine` (6379) e Meilisearch como service containers e executa `npm run test:integration -- --coverage` no job de aplicação — porém o gatilho atual cobre apenas `push` em `main/master/develop`, `pull_request` para `main/master` e `workflow_dispatch`. Opções:
   - abrir PR do candidato de consolidação (`integracao/consolidacao-dem20261123-candidato` ou SHA mais recente da linha global) contra `main`/`develop` → dispara o gate completo; **ou**
   - `workflow_dispatch` manual do workflow `ci.yml` apontando para o SHA candidato (requer permissão de dispatch — decisão do Agente 94/Tess ou humano); **ou**
   - adicionar gatilho `push`/`workflow_dispatch` para branches `integracao/**` em `ci.yml` — **fora do meu escopo** (`.github/workflows/**` é propriedade do Agente 94); abrir handoff se a equipe optar por essa rota.
2. **Via ambiente autorizado com Docker:** qualquer host/VM com Docker Engine utilizável (daemon local ou `DOCKER_HOST` remoto autorizado — NUNCA TCP 2375) → `npm install`, `npm run test:integration` (o `pretest` sobe `docker-compose.yml` + `docker-compose.postgres-local.yml` e cria `prospectordb_test` com pgvector e papel `prospector_app` NOSUPERUSER), depois `npm run setup:db:check` e `scripts/security/*rls-coverage*` conforme handoff.
3. **Classificação de falhas quando rodar:** separar regressão real vs flake vs pré-existente com baseline; abrir handoffs por domínio (Squad 10 para schema/RLS, Squad 20 para rotas/workers).
4. **Registro:** anexar saída do CI (ou do ambiente autorizado) em `.agents/runs/` com SHA exato avaliado.

### Pendência

Gate `test:integration` + verificações RLS/tenancy (`setup:db:check`, cobertura RLS) **continua aberto** até execução em CI ou ambiente autorizado. Handoff permanece `em-andamento` aguardando provedor de ambiente (coordenação: Agente 94/Tess para CI, Agente 10/Hélio para infra, ou execução manual autorizada).
