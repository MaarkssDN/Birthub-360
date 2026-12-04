# Parecer Silas (09) — Auditoria pós-Onda 3

- **Missão:** `AUDIT-POS3-02`
- **Entrega:** `agente/02-env-harness-s00` @ `22f48da756db3ccbc59dac85e356b8579ab4dc10`
- **Agente:** 02 — Bento (Test Harness & Ambiente de Execução, Squad 00)
- **Worktree auditado:** `C:\Github\Birthub-360-worktrees\squads\squad-00\wt-02-env-harness` (HEAD = SHA auditado, `git status --porcelain -uno` limpo)
- **Data:** 2026-11-26
- **Veredito:** ❌ **REPROVADO**

## 1. Escopo vs ownership

Diff do commit (4 arquivos, +523):

| Arquivo | Ownership | Veredito |
|---|---|---|
| `docker-compose.test.yml` (novo, raiz) | **não consta nominalmente na MATRIZ**; AGENTS resume compose/infra para Squad 90/93 | ⚠️ gap de ownership a regularizar |
| `scripts/test/pos3-02-env-harness.mjs` (novo) | **`scripts/test/**` também não está nominalmente na MATRIZ**; coerente com o papel de harness do 02, mas precisa de registro explícito | ⚠️ gap de ownership a regularizar |
| `.agents/runs/pos3-02-env-harness.md` | memória operacional compartilhada (há precedente de runs por agente; a matriz resume `.agents/runs/**` para 00, inconsistência já conhecida) | ✅ aceitável como runbook |
| `.agents/handoffs/onda-4/02-para-04-env-harness-pronto.md` | handoff próprio do 02 | ✅ |

`.agents/MATRIZ_PROPRIEDADE.md:10` lista para o 02 apenas `tests/setup/**`, `jest.config.js` e `vitest.config.ts`; `scripts/test/**` e `docker-compose.test.yml` não aparecem. `AGENTS.md:512-513` e `MATRIZ_PROPRIEDADE.md:137` colocam `infrastructure/**`, `charts/**`, `Dockerfile`, `docker-compose.yml` e `infrastructure/docker/**` no Squad 90/93. O roster descreve o 02 como dono de "containers de teste", e a missão o descreve como entrega do Bento — mas a matriz vigente é autoridade estrita e já existe gap reconhecido para overlays compose (`.agents/reviews/squad-90-93-max-docker-hardening-20261124.md:53`). **Exigir confirmação explícita do coordenador**: registrar `docker-compose.test.yml` + `scripts/test/pos3-02-env-harness.mjs` como propriedade do 02 (ou mover para caminho já autorizado). Não é suficiente o arquivo "parecer" de teste.

`prepare-integration-env.js`, `.env.test.example`, `docker-compose.yml`, `docker-compose.postgres-local.yml`, `package.json`, `vitest.integration.config.ts` e `tests/integration/**`: diff vazio — nenhum arquivo de outro dono foi alterado.

## 2. Bloqueadores

1. **Initdb do Postgres provavelmente falha em volume novo.** `docker-compose.test.yml:55-58` monta `scripts/db/02-enable-extensions.sql`, que executa `CREATE EXTENSION IF NOT EXISTS postgis` (`scripts/db/02-enable-extensions.sql:2`). A imagem `pgvector/pgvector` instala apenas pgvector (o próprio `docker/postgres/Dockerfile:1-9` precisa adicionar `postgresql-17-postgis-3` por `apt` para ter PostGIS). Com `pos3_02_pgdata` novo, o primeiro `up --wait` tende a abortar no initdb antes do bootstrap. Correção cirúrgica: **não montar `02-enable-extensions.sql`/`03-create-langfuse-db.sql` no harness de teste** (PostGIS não é usado pelas migrations — grep sem ocorrência) ou usar imagem PostGIS+pgvector pinada. Se o problema for confirmado na stack compartilhada, abrir handoff para o dono de infra (93/90) — não é escopo do 02 editar `docker-compose.postgres-local.yml`.

2. **Seed de compliance executado antes das migrations — falha determinística em banco vazio.** `scripts/test/pos3-02-env-harness.mjs:160-173` roda `create-app-role.sql.tpl` e `buildComplianceSeedSql()`; a ordem em `main()` é `ensureDatabase → bootstrapRolesAndExtensions → writeEnvTest → assert → runMigrations → runTests` (`:260-273`). Num `prospectordb_pos3_02_test` recém-criado, `Organization`, `OrganizationAiConsent` e `OptOutRecord` ainda não existem — elas são criadas por migrations (`prisma/migrations/20260716232635_init/migration.sql:5`, `20260815120000_opt_out_record/migration.sql:17`, `20260924000000_voice_hub_models/migration.sql:95`). O `psql -v ON_ERROR_STOP=1` falha no primeiro `INSERT`. Ordem correta (espelhando o CI): pré-migrate só papéis/extensões → `prisma generate`/`migrate deploy` → **re-bootstrap idempotente pós-migrate** (`ci.yml:258-271` faz migrate → re-bootstrap) → `buildComplianceSeedSql()` → vitest. Sem isso, o primeiro run e todo `--purge` não sobem.

3. **Imagem do Postgres sem digest pinado.** `docker-compose.test.yml:34` usa `pgvector/pgvector:pg17` (tag móvel). Redis e Meilisearch estão pinados por sha256 (`:71`, `:93`), mas o requisito de pinning vale para todas as imagens. Fixar `@sha256:` (e avaliar `pg16` para paridade com CI — `ci.yml:106,451` — ou registrar a decisão de `pg17`).

4. **Falhas após `up` podem deixar a stack `pos3_02_*` de pé.** `fail()` chama `process.exit()` (`:112-115`) dentro do `try` de `main()`; `process.exit` não executa `finally` (verificado: `node -e "try{process.exit(1)}finally{console.log('x')}"` não imprime). Além disso `stackUp` só vira `true` após `up` retornar sucesso (`:249-258`), então falha parcial do `up` também não dispara cleanup. Corrigir para que qualquer erro pós-`up` execute `compose down` salvo `--keep-up`.

5. **`--db` validação insuficiente + interpolação SQL.** `:231-234` aceita qualquer string terminada em `_test`; o valor é interpolado em `WHERE datname='${dbName}'` e `CREATE DATABASE "${dbName}"` (`:140-156`). Aspas/ponto-e-vírgula no nome permitem SQL injection no `psql` do superusuário do container e nomes inválidos/truncados (>63 bytes). Validar identificador estrito (ex.: `^[A-Za-z_][A-Za-z0-9_]*_test$` + limite de 63 bytes) e usar quoting seguro (`format('%I')`/variável psql), não concatenação.

## 3. Observações não bloqueantes

- **Contrato de env inconsistente:** o script lê `APP_ROLE_PASSWORD`/`MIGRATOR_ROLE_PASSWORD` (`:51-55`), mas o compose consome `APP_DB_PASSWORD`/`MIGRATOR_DB_PASSWORD` (`docker-compose.test.yml:44-45`) e `MEILI_MASTER_KEY` (`:96`) sem que o `.env.test` gerado seja atualizado a partir dele. Com defaults funciona; com overrides de senha a stack e o `.env.test` divergem. `POSTGRES_USER`/`POSTGRES_DB` também são overridáveis no compose, mas `BOOTSTRAP_SUPERUSER`/`BOOTSTRAP_DB` são fixos no script (`:45-47`).
- **`.env.test` é sobrescrito incondicionalmente** (`:183-208`) sem backup/aviso; aceitável para harness determinístico, mas convém documentar ou preservar customizações.
- **`parseArgs`:** flags depois de `--` continuam sendo interpretadas como opções (`:64-83`), e `String.replace` com valor de env pode interpretar padrões `$` (`:194-200`). Baixo risco com defaults, mas frágil com overrides.
- **Volumes:** as chaves `pos3_02_*` são prefixadas pelo projeto Compose (`pos3-02-env-harness_pos3_02_*` na prática); o isolamento é real e `down -v` é seguro, mas o runbook pode ser mais preciso.
- **Paridade:** `pg17` local vs `pg16` no CI e Meilisearch `v1.6` local vs `v1.12` no CI — o runbook reconhece; para um harness de integração, alinhar ou justificar.
- **Credenciais default** são dev/test e os binds são `127.0.0.1` (`:47`,`:75`,`:100`), `restart:'no'`, `no-new-privileges`, healthchecks e volumes isolados — padrão aceitável para harness local; não reutilizar fora de localhost/CI efêmero.
- **Honestidade:** o runbook declara Docker indisponível (App Control), `node_modules` oco e **nenhuma suíte executada**; não há claim de verde. Correto.

## 4. Condições para re-submissão

1. Corrigir a ordem bootstrap/migrations/seed conforme §2.2 e cobrir o caso "volume novo" estaticamente ou em host com Docker.
2. Remover/condicionar o initdb de PostGIS ou trocar por imagem adequada pinada por digest (§2.1 e §2.3).
3. Garantir cleanup em todos os caminhos de erro pós-`up` (§2.4).
4. Endurecer `--db` com identificador seguro e quoting SQL (§2.5).
5. Regularizar ownership de `docker-compose.test.yml` e `scripts/test/pos3-02-env-harness.mjs` na MATRIZ/missão (§1).
6. Alinhar nomes de env de senha (`APP_DB_PASSWORD`, `MIGRATOR_DB_PASSWORD`, `MEILI_MASTER_KEY`) ou documentar que só defaults são suportados.
7. Em host com Docker funcional, anexar resultado real das suítes alvo; até lá o status correto é **IMPLEMENTADO / NÃO EXECUTADO**, não TESTADO.

## 5. Verificações executadas nesta auditoria

- `git show --stat/--name-status HEAD` → 4 arquivos, todos aditivos; worktree do autor limpo.
- `git diff HEAD^ HEAD -- scripts/test/prepare-integration-env.js .env.test.example docker-compose.yml docker-compose.postgres-local.yml package.json vitest.integration.config.ts tests/integration` → vazio.
- `node --check scripts/test/pos3-02-env-harness.mjs` → OK.
- `node scripts/test/pos3-02-env-harness.mjs --down` → exit 1 com falha-fast de Docker indisponível (coerente com o bloqueio declarado).
- `python -c "yaml.safe_load(...)"` em `docker-compose.test.yml` → OK.
- `git diff --check HEAD^ HEAD` → limpo.
- `node -e` com `try/process.exit/finally` → confirmou bypass de `finally` (§2.4).
- Não executei stack nem suítes (Docker indisponível neste host), coerente com o relatório do autor.

## 6. Sumário

Escopo de arquivos pequenos e honesto quanto ao bloqueio ambiental, **mas** a entrega não está pronta: há falha determinística de bootstrap em banco vazio, risco de falha de initdb por PostGIS ausente na imagem base, imagem sem digest, cleanup incompleto em erros, validação fraca de `--db` e ownership ainda não registrado para compose/script na raiz. **REPROVADO** — re-submeter após as correções acima.
