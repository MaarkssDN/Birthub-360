# Prova viva de migrations em Postgres sintético (PGlite) — Vera 12, 2026-12-13

Item 13, ordem de Marcelo 19:01. Clone `vera-prova-migrations/repo`, branch `agente/12-integracao-migrations-voo`, base main `a3ae71310`. R$ 0, produção NO-GO, sem dado real.

## Método e limites declarados

- VM sem PostgreSQL nativo e sem Docker. Banco sintético = **PGlite** (PostgreSQL real compilado em WASM, pacote já presente no workspace), extensões `vector` e `pg_trgm` carregadas, papéis `prospector_migrator` (BYPASSRLS) e `prospector_app` criados como no bootstrap oficial.
- Aplicação direta dos 164 arquivos `migration.sql` em ordem lexicográfica via `db.exec`, um a um, parando na primeira falha. Script e log em `~/workspace/vera-prova-migrations/prova-pglite-direta.mjs` e `logs/prova-pglite-direta.log`.
- `prisma migrate deploy` via socket PGlite: **NÃO EXECUTADO** — o engine do Prisma retornou P1001 (não alcança o socket), embora o servidor PGlite suba e loopback funcione para outros clientes. Consequentemente `verify:migration-drift` (diff contra datasource) também **NÃO EXECUTADO** nesta VM; a prova de drift exit 0 vigente é a de 2026-12-12 em PostgreSQL 16 nativo sobre a main `1bc90888`, e a prova definitiva é o CI do PR com drift bloqueante.

## Resultado

- **164/164 migrations aplicadas, exit 0**, sem falha.
- Banco resultante: 170 tabelas em `public` (171 na prova nativa, que incluía `_prisma_migrations`), 177 policies RLS, 166 tabelas com FORCE RLS — idênticos aos números da prova nativa de 2026-12-12.
