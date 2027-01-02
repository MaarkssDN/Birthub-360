import { describe, expect, it } from 'vitest';
// @ts-expect-error módulo .mjs sem tipos
import { findDumpFiles } from '../../../scripts/ci/check-no-db-dumps.mjs';

describe('check-no-db-dumps (B-14)', () => {
  it('bloqueia extensões de dump', () => {
    expect(
      findDumpFiles(['a.sql', 'backups/x.sql.gz', 'db.dump', 'x.backup', 'y.BAK', 'src/ok.ts']),
    ).toEqual(['a.sql', 'backups/x.sql.gz', 'db.dump', 'x.backup', 'y.BAK']);
  });
  it('não isenta formatos de backup nem dentro dos diretórios aprovados', () => {
    expect(
      findDumpFiles(['scripts/db/customers.backup', 'prisma/migrations/x/clientes.sql.gz', 'scripts/db/a.dump']),
    ).toEqual(['scripts/db/customers.backup', 'prisma/migrations/x/clientes.sql.gz', 'scripts/db/a.dump']);
  });
  it('permite SQL de migração do Prisma', () => {
    expect(findDumpFiles(['prisma/migrations/2026_init/migration.sql'])).toEqual([]);
  });
  it('bloqueia banco binário e dump compactado fora de backups/', () => {
    const offenders = [
      'data/app.sqlite',
      'data/app.sqlite3',
      'data/app.db',
      'data/app.db-wal',
      'dump.rdb',
      'appendonly.aof',
      'clientes.pgdump',
      'clientes.dump.gz',
      'clientes.sql.xz',
      'backup-2026.tar.gz',
      'pg_dump-2026.zip',
    ];
    expect(findDumpFiles([...offenders, 'src/ok.ts'])).toEqual(offenders);
  });
  it('bloqueia qualquer conteúdo em backups/ ou dumps/, mesmo renomeado', () => {
    expect(
      findDumpFiles(['backups/clientes.json', 'ops/dumps/export.csv', 'backups/.gitkeep', 'dumps/README.md']),
    ).toEqual(['backups/clientes.json', 'ops/dumps/export.csv']);
  });
  it('não bloqueia código de backup nem arquivo compactado sem nome de dump', () => {
    expect(
      findDumpFiles([
        'scripts/backup/run-backup-restore-drill.ts',
        'scripts/backup.sh',
        'docs/BACKUP-MANIFEST.md',
        'public/design-lab/_baseline/v2.0-entregue.tar.gz',
        'scripts/db/create-app-role.sql',
        'migrate.sql',
      ]),
    ).toEqual([]);
  });
});
