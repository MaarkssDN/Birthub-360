#!/usr/bin/env node
/**
 * B-05 / C10 — Trava fail-closed de migrações (Agente 12 Vera).
 *
 * Problema: os caminhos oficiais já migram antes de subir (CMD do Dockerfile,
 * deploy-ec2.sh, hook Helm pre-install/pre-upgrade), mas `npm run start`
 * (`node dist/server.cjs`) e qualquer override de command sobem SEM verificar
 * se o banco está no schema esperado — e /health/ready só faz `SELECT 1`.
 *
 * Esta trava fecha o buraco no ponto de partida: compara as migrações
 * versionadas em prisma/migrations/ com `_prisma_migrations` e sai != 0
 * (fail-closed) se houver pendente, falha não resolvida, tabela ausente ou
 * erro de conexão. Uso no boot: `node prisma/migration-guard/check-migrations-applied.mjs && exec npm run start`
 * (fiação no Dockerfile/package.json é dos donos 93/00 — ver handoff).
 *
 * Sem segredo no log: nunca imprime DATABASE_URL.
 */
import { readdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Avalia o estado das migrações. Pura e testável.
 * @param {string[]} expected nomes das pastas em prisma/migrations (ordenadas)
 * @param {Array<{migration_name:string, finished_at:unknown, rolled_back_at:unknown}>} applied linhas de _prisma_migrations
 * @returns {{ok:boolean, pending:string[], failed:string[], unknownApplied:string[]}}
 */
export function evaluateMigrations(expected, applied) {
  if (!Array.isArray(expected) || expected.length === 0) {
    return { ok: false, pending: [], failed: [], unknownApplied: [], reason: 'sem-migracoes-versionadas' };
  }
  if (!Array.isArray(applied)) {
    return { ok: false, pending: [...expected], failed: [], unknownApplied: [], reason: 'historico-indisponivel' };
  }
  const byName = new Map();
  for (const row of applied) {
    if (row && typeof row.migration_name === 'string') byName.set(row.migration_name, row);
  }
  const pending = [];
  const failed = [];
  for (const name of expected) {
    const row = byName.get(name);
    if (!row) { pending.push(name); continue; }
    if (row.rolled_back_at) { pending.push(name); continue; }
    if (!row.finished_at) failed.push(name); // começou e não terminou: estado quebrado
  }
  const expectedSet = new Set(expected);
  const unknownApplied = [...byName.keys()].filter((n) => !expectedSet.has(n));
  // unknownApplied (banco à frente do código) não bloqueia sozinho: rollback de
  // código com migração aditiva é cenário legítimo. Pendente/falha bloqueia.
  return { ok: pending.length === 0 && failed.length === 0, pending, failed, unknownApplied };
}

export function listExpectedMigrations(migrationsDir) {
  if (!existsSync(migrationsDir)) return [];
  return readdirSync(migrationsDir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && existsSync(join(migrationsDir, e.name, 'migration.sql')))
    .map((e) => e.name)
    .sort();
}

async function main() {
  const here = dirname(fileURLToPath(import.meta.url));
  const migrationsDir = process.env.MIGRATIONS_DIR || join(here, '..', 'migrations');
  const expected = listExpectedMigrations(migrationsDir);
  const url = process.env.DIRECT_URL || process.env.DATABASE_URL;
  if (!url) {
    console.error('[B-05] FALHA FECHADA: DATABASE_URL/DIRECT_URL ausente; não é possível provar migrações aplicadas.');
    process.exit(1);
  }
  let rows;
  try {
    const { default: pg } = await import('pg');
    const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 10_000 });
    await client.connect();
    try {
      const res = await client.query(
        'SELECT migration_name, finished_at, rolled_back_at FROM "_prisma_migrations"',
      );
      rows = res.rows;
    } finally {
      await client.end().catch(() => {});
    }
  } catch (err) {
    // Inclui tabela ausente (banco nunca migrado): fail-closed, sem vazar URL.
    console.error(`[B-05] FALHA FECHADA: não foi possível ler _prisma_migrations (${err?.code || err?.name || 'erro'}). Rode prisma migrate deploy antes de subir.`);
    process.exit(1);
  }
  const verdict = evaluateMigrations(expected, rows);
  if (!verdict.ok) {
    if (verdict.pending.length) console.error(`[B-05] FALHA FECHADA: migrações pendentes: ${verdict.pending.join(', ')}`);
    if (verdict.failed.length) console.error(`[B-05] FALHA FECHADA: migrações iniciadas e não concluídas: ${verdict.failed.join(', ')}`);
    if (verdict.reason) console.error(`[B-05] FALHA FECHADA: ${verdict.reason}`);
    process.exit(1);
  }
  console.log(`[B-05] OK: ${expected.length} migrações versionadas aplicadas${verdict.unknownApplied.length ? ` (banco à frente: ${verdict.unknownApplied.length} fora deste código)` : ''}.`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch(() => { console.error('[B-05] FALHA FECHADA: erro inesperado na trava de migrações.'); process.exit(1); });
}
