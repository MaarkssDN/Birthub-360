import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  auditMigrationHygiene,
  auditMigrations,
} from '../../../scripts/db/check-migration-safety';

const tempDirs: string[] = [];

function makeTree(migrations: Record<string, string | null>, rootFiles: string[] = []) {
  const root = mkdtempSync(join(tmpdir(), 'migration-hygiene-'));
  tempDirs.push(root);
  const migrationsDir = join(root, 'prisma', 'migrations');
  mkdirSync(migrationsDir, { recursive: true });
  for (const [name, sql] of Object.entries(migrations)) {
    mkdirSync(join(migrationsDir, name));
    if (sql !== null) writeFileSync(join(migrationsDir, name, 'migration.sql'), sql);
  }
  for (const file of rootFiles) writeFileSync(join(root, file), 'SELECT 1;');
  return { root, migrationsDir };
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('auditMigrationHygiene (item 20)', () => {
  it('aceita migrations bem formadas com timestamps únicos', () => {
    const { root, migrationsDir } = makeTree({
      '20260101000000_init': 'CREATE TABLE "A" ("id" TEXT);',
      '20260102000000_add_b': 'CREATE TABLE "B" ("id" TEXT);',
    });
    expect(auditMigrationHygiene(migrationsDir, root)).toEqual([]);
  });

  it('reprova timestamp duplicado novo', () => {
    const { root, migrationsDir } = makeTree({
      '20260101000000_init': 'SELECT 1;',
      '20260101000000_outra': 'SELECT 1;',
    });
    const violations = auditMigrationHygiene(migrationsDir, root);
    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain('20260101000000');
  });

  it('aceita o par histórico congelado, mas reprova um terceiro membro', () => {
    const pair = makeTree({
      '20260802220000_company_news_mentions': 'SELECT 1;',
      '20260802220000_google_workspace_connection': 'SELECT 1;',
    });
    expect(auditMigrationHygiene(pair.migrationsDir, pair.root)).toEqual([]);

    const trio = makeTree({
      '20260802220000_company_news_mentions': 'SELECT 1;',
      '20260802220000_google_workspace_connection': 'SELECT 1;',
      '20260802220000_terceira': 'SELECT 1;',
    });
    expect(auditMigrationHygiene(trio.migrationsDir, trio.root)).toHaveLength(1);
  });

  it('reprova nome fora do padrão, migration.sql ausente e vazio novo', () => {
    const { root, migrationsDir } = makeTree({
      'sem-timestamp': 'SELECT 1;',
      '20260101000000_sem_sql': null,
      '20260102000000_vazia': '  \n',
    });
    expect(auditMigrationHygiene(migrationsDir, root)).toHaveLength(3);
  });

  it('aceita a migration vazia histórica congelada', () => {
    const { root, migrationsDir } = makeTree({
      '20260925000002_create_voice_hub_tables': '',
    });
    expect(auditMigrationHygiene(migrationsDir, root)).toEqual([]);
  });

  it('reprova SQL solto na raiz do repositório', () => {
    const { root, migrationsDir } = makeTree(
      { '20260101000000_init': 'SELECT 1;' },
      ['migrate.sql'],
    );
    const violations = auditMigrationHygiene(migrationsDir, root);
    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain('migrate.sql');
  });
});

describe('auditMigrations — bloco de rollback (item 20)', () => {
  it('aceita as formas de bloco já usadas no repositório', () => {
    const { migrationsDir } = makeTree({
      '20260101000000_drop_a':
        '-- ROLLBACK (manual, se necessário): recriar a coluna\nALTER TABLE "A" DROP COLUMN "x";',
      '20260102000000_drop_b': '-- Rollback: recriar\nALTER TABLE "B" DROP COLUMN "y";',
    });
    const results = auditMigrations(migrationsDir);
    expect(results.every((r) => r.hasRollbackBlock && r.passed)).toBe(true);
  });

  it('continua reprovando destrutiva nova sem bloco de rollback', () => {
    const { migrationsDir } = makeTree({
      '20260101000000_drop_a': 'ALTER TABLE "A" DROP COLUMN "x";',
    });
    const [result] = auditMigrations(migrationsDir);
    expect(result.hasRollbackBlock).toBe(false);
    expect(result.passed).toBe(false);
  });
});
