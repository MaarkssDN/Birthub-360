# Evidência 09 (Claude) — integration/e2e no head `6a2789c4ba7c68cb5da90761abbde6fcad9cdaa4`
Runtime Claude (exceção humana 2026-12-03). Worktree C: `audit-09-l6` detached no SHA. Banco **isolado** `audit09_integ_test` no Postgres local (:5434, container birthhub_postgres, pgvector pg17), criado só para esta auditoria (não usa `prospectordb_test`). Roles do ambiente local (`prospector_migrator`/`prospector_app`). Redis db 9. Não é parecer.

| Etapa | Comando | Resultado | Detalhe | Hora |
|---|---|---|---|---|
| criar banco | CREATE DATABASE audit09_integ_test | exit 0 | CREATE DATABASE | 17:24 |
| migrate deploy | npx prisma migrate deploy | exit 0 | The following migration(s) have been applied: All migrations have been successfully applied.  | 17:24 |
| bootstrap-app-role | scripts/db/bootstrap-app-role.sh | exit 0 | Papeis prospector_migrator (dono) e prospector_app (DML) prontos em audit09_integ_test. Migrations: DIRECT_URL=prospector_migrator; app: DATABASE_URL=prospector | 17:24 |
| test:integration | vitest -c vitest.integration.config.ts --no-file-parallelism | exit 1 | arquivos 407, testes 542/858, falhas 157, puladas 159 | 17:50 |
| build | npm run build | exit 0 | ✅ verify:pwa-precache — dist/sw.js precacheia 249 entrada(s), 12768.14 KiB reais em dist/. Precache não está vazio | 17:55 |
| verify:pwa-precache | npm run verify:pwa-precache | exit 0 | ✅ verify:pwa-precache — dist/sw.js precacheia 249 entrada(s), 12768.14 KiB reais em dist/. Precache não está vazio nem desalinhado do  | 17:55 |
| npm audit | npm audit (raiz) | exit 0 | found 0 vulnerabilities | 17:55 |
| npm audit | agente-codigo-local | exit 0 | found 0 vulnerabilities | 17:55 |
