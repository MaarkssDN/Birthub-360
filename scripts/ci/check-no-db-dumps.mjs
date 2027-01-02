#!/usr/bin/env node
/**
 * B-14 — bloqueia dumps/backups de banco no Git (AGENTS.md §22/§24).
 *
 * Uso:
 *   node scripts/ci/check-no-db-dumps.mjs            # arquivos em staging (pre-commit)
 *   node scripts/ci/check-no-db-dumps.mjs --all      # todos os arquivos versionados (CI)
 *
 * Bloqueia, em qualquer diretório:
 *   - SQL/dump solto ou compactado: .sql, .sql.gz/.bz2/.xz/.zip/.zst, .dump*, .pgdump*;
 *   - backup/banco binário: .backup, .bak, .sqlite, .sqlite3, .db (+ -journal/-wal/-shm),
 *     .rdb, .aof, .duckdb, .mdb, .accdb;
 *   - arquivo com nome de dump/backup em formato de arquivo compactado (.tar, .tar.gz, .zip…);
 *   - qualquer conteúdo em diretório `backups/` ou `dumps/` (exceto .gitkeep/README.md),
 *     mesmo renomeado para outra extensão.
 * Exceção: arquivos `.sql` puros em `prisma/migrations/**`, `scripts/db/` e `migrate.sql`
 * — SQL de código versionado. Formatos de backup/compactados continuam bloqueados
 * mesmo nesses diretórios.
 */
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const COMPRESSION = String.raw`(\.(gz|bz2|xz|zip|zst|7z))?`;
const DUMP_PATTERN = new RegExp(
  String.raw`\.(sql|dump|pgdump)${COMPRESSION}$` +
    String.raw`|\.(backup|bak|sqlite3?|db(-journal|-wal|-shm)?|rdb|aof|duckdb|mdb|accdb)$` +
    String.raw`|(^|/)[^/]*(dump|backup)[^/]*\.(tar${COMPRESSION}|zip|gz|bz2|xz|zst|7z)$`,
  'i',
);
// Conteúdo em backups/ ou dumps/ é dump por localização, qualquer que seja a extensão.
// (scripts/backup/** é código e não casa: o diretório precisa ser backups/ ou dumps/.)
const BACKUP_DIR_PATTERN = /(^|\/)(backups|dumps)\//i;
const BACKUP_DIR_ALLOWED = /(^|\/)(\.gitkeep|README\.md)$/i;
// Exceção só para SQL de código versionado em locais aprovados — e apenas `.sql` puro.
const ALLOWED_SQL_PATTERN = /^(prisma\/migrations\/|scripts\/db\/)|^migrate\.sql$/;
const PLAIN_SQL_PATTERN = /\.sql$/i;

export function findDumpFiles(paths) {
  return paths.filter((p) => {
    if (PLAIN_SQL_PATTERN.test(p) && ALLOWED_SQL_PATTERN.test(p)) return false;
    if (DUMP_PATTERN.test(p)) return true;
    return BACKUP_DIR_PATTERN.test(p) && !BACKUP_DIR_ALLOWED.test(p);
  });
}

function listFiles(all) {
  const args = all
    ? ['ls-files', '-z']
    : ['diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z'];
  // maxBuffer alto: `git ls-files` deste repo passa de 1 MB (14 mil arquivos) e o
  // padrão do Node (1 MB) fazia o --all estourar com ENOBUFS em vez de conferir.
  return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
    .split('\0')
    .filter(Boolean);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const offenders = findDumpFiles(listFiles(process.argv.includes('--all')));
  if (offenders.length > 0) {
    console.error('[B-14] Dump/backup de banco bloqueado (pode conter dados pessoais — LGPD):');
    for (const f of offenders) console.error(`  - ${f}`);
    console.error(
      'Remova do staging (git restore --staged <arquivo>) e guarde fora do repositório.',
    );
    process.exit(1);
  }
  console.log('[B-14] Nenhum dump de banco detectado.');
}
