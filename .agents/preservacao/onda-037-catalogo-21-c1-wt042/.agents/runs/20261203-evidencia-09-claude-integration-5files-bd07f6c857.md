# Evidência 09 (Claude) — integration/e2e no head `bd07f6c857da7b885faa451c2e4964e861a1b848`
Runtime Claude (exceção humana 2026-12-03). Worktree C: `audit-09-l6` detached no SHA. Banco **isolado** `audit09_integ_test` no Postgres local (:5434, container birthhub_postgres, pgvector pg17), criado só para esta auditoria (não usa `prospectordb_test`). Roles do ambiente local (`prospector_migrator`/`prospector_app`). Redis db 9. Não é parecer.

| Etapa | Comando | Resultado | Detalhe | Hora |
|---|---|---|---|---|
| criar banco | CREATE DATABASE audit09_integ_test | exit 0 | CREATE DATABASE | 23:58 |
| migrate deploy | npx prisma migrate deploy | exit 0 | The following migration(s) have been applied: All migrations have been successfully applied.  | 23:58 |
| bootstrap-app-role | scripts/db/bootstrap-app-role.sh | exit 0 | Papeis prospector_migrator (dono) e prospector_app (DML) prontos em audit09_integ_test. Migrations: DIRECT_URL=prospector_migrator; app: DATABASE_URL=prospector | 23:58 |
| test:integration | vitest -c vitest.integration.config.ts --no-file-parallelism | exit 1 | arquivos 10, testes 21/26, falhas 5, puladas 0 | 23:59 |
