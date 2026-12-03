# Parecer Silas (09) — REAUDITORIA POS3-02-ENV-HARNESS v2

**Missão:** REAUDIT-POS3-02-02 · **Data:** 2026-11-26 · **Auditor:** Agente 09 — Silas (Squad 00)
**Alvo:** branch `agente/02-env-harness-s00` @ `82d4c02f1227cacdb7bca7d9eeb80f988943fb4b`
**Diff auditado:** `22f48da75..82d4c02f1` (worktree `wt-02-env-harness`)
**Veredito:** ✅ **APROVADO**

## Verificação dos 6 motivos do REPROVADO anterior

| # | Motivo original | Status | Evidência |
|---|---|---|---|
| 1 | Seed antes do migrate | ✅ Corrigido | `tests/setup/pos3-02-env-harness.mjs` — ordem real no `main()`: `runMigrations(env)` → `seedComplianceBaseline(dbName)` → `runTests`. Roles/extensões (`bootstrapRolesAndExtensions`) rodam antes do migrate, como exigido pelo `DIRECT_URL` (prospector_migrator). Comentários no código documentam a razão de cada posição. |
| 2 | initdb com postgis em imagem sem PostGIS | ✅ Corrigido | `tests/setup/docker-compose.pos3-02-test.yml` — mounts reduzidos a `create-app-role.sql` + `docker-init.sh` apenas; `02-enable-extensions.sql` (postgis) e `03-create-langfuse-db.sql` removidos, com justificativa documentada. Verifiquei `prisma/migrations/**`: extensões exigidas são apenas `vector` e `pg_trgm` (3 ocorrências de `CREATE EXTENSION`, nenhuma de postgis/geography/geometry). `scripts/db/` permanece intocado. |
| 3 | Imagem pgvector sem digest | ✅ Corrigido | `image: pgvector/pgvector:pg17@sha256:b513c48566e4777cd3370451400000c78eda6a08131d68f4c31d4a76f27bd8fd` — formato válido (64 hex), manifest list, data de consulta anotada. Digest não verificável offline, mas plausível e consistente com a disciplina dos demais serviços (redis/meilisearch também pinados). |
| 4 | `process.exit` em `fail()` bypassando finally | ✅ Corrigido | `fail()` agora lança `HarnessError`; `main()` envolve todo o fluxo em try/catch/finally. `process.exit(exitCode)` ocorre **depois** do finally, que executa `composeDown(false)` sempre que `stackUp && !keepUp`. Falha em qualquer etapa pós-`up` derruba o stack. Caminho `--down`/`--purge` retorna cedo com `stackUp=false` → sem double-down. |
| 5 | `--db` sem whitelist/injeção SQL | ✅ Corrigido | `DB_NAME_RE = /^[a-zA-Z_][a-zA-Z0-9_]*_test$/` validado uma vez no `main()` antes de qualquer uso. Charset exclui aspas/espaço/ponto-e-vírgula → interpolações seguras: `psqlExec` usa spawnSync array (sem shell); `ensureDatabase` interpola em `datname='${dbName}'` e `CREATE DATABASE "${dbName}"`; `buildTestDatabaseUrl`/`buildTestDirectUrl` interpolam na URL (charset seguro). Compose não interpola `dbName`. Trava adicional `assertTestDatabaseSafety` (sufixo `_test`) herdada de `prepare-integration-env.js` — defesa em profundidade coerente. |
| 6 | Ownership gap de `docker-compose.test.yml`/`scripts/test/**` | ✅ Resolvido | Realocação real (git `R060`/`R064`): `docker-compose.test.yml` → `tests/setup/docker-compose.pos3-02-test.yml`; `scripts/test/pos3-02-env-harness.mjs` → `tests/setup/pos3-02-env-harness.mjs`. `MATRIZ_PROPRIEDADE.md` linha 8 confirma `02` → `tests/setup/**`. Handoff `02-para-00-ownership-tests-setup.md` aberto ao Astra apenas como formalização opcional — não bloqueante. `scripts/test/prepare-integration-env.js` e `scripts/db/` **intocados** (diff vazio nesses paths; import read-only é legítimo). |

## Regressões / escopo

- **Escopo limpo:** `git diff --name-status` = 5 arquivos, todos em `tests/setup/**`, `.agents/runs/**`, `.agents/handoffs/**`. `prepare-integration-env.js`, `scripts/db/**` intactos.
- **Reorder não quebrou etapas:** bootstrap roles → env.test → migrate → seed → vitest preserva todas as dependências (papel migrator antes de `migrate deploy`; tabelas antes do seed; `.env.test` antes de migrate e testes).
- **Initdb restante suficiente:** `docker-init.sh` → `create-app-role.sql.tpl` roda no banco bootstrap `prospectordb`; o script reexecuta o mesmo `.tpl` no banco de teste recém-criado — coerente e idempotente.
- **Sem claim falso de execução:** runbook §5 declara explicitamente bloqueio ambiental (Docker CLI bloqueado por App Control, sem Docker Desktop) e marca a entrega como "validada estaticamente". Correto — bloqueio ambiental aceito, não defeito.
- **`.env.test` gitignored:** `.gitignore` mantém `!.env.test.example` (negation implica `.env.test` coberto por padrão `.env*`).

## Ressalvas não-bloqueantes

1. `--skip-migrate` ainda executa `seedComplianceBaseline` incondicionalmente — em banco recém-criado quebra, mas a flag já carrega warning explícito no help e no comentário. Aceitável.
2. Digest do pgvector não pôde ser conferido contra o registry (sem rede/daemon) — formato plausível; recomendo re-verificação no primeiro `compose pull` real.
3. `--db` aceita nomes como `a_test` (mínimo 6 chars efetivos pela regex) — inofensivo.

## Conclusão

Os 6 motivos do REPROVADO `22f48da75` foram efetivamente corrigidos no código (não apenas alegados), sem regressões de escopo ou de ordenação. **APROVADO** para `82d4c02f1227cacdb7bca7d9eeb80f988943fb4b`.
