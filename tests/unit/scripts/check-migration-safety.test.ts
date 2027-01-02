import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  auditMigrationHygiene,
  auditMigrations,
  findRiskyStatements,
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
    const { root, migrationsDir } = makeTree({ '20260101000000_init': 'SELECT 1;' }, [
      'migrate.sql',
    ]);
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

describe('findRiskyStatements — padrões de risco (Vera 12, 2027-01-01)', () => {
  it('reprova ADD CONSTRAINT sem NOT VALID (caso real 20261217)', () => {
    const sql =
      'ALTER TABLE "FeatureFlag" ADD CONSTRAINT "FeatureFlag_rolloutPercentage_range" ' +
      'CHECK ("rolloutPercentage" IS NULL OR ("rolloutPercentage" >= 0 AND "rolloutPercentage" <= 100));';
    expect(findRiskyStatements(sql)).toHaveLength(1);
  });

  it('aceita ADD CONSTRAINT NOT VALID + VALIDATE, inclusive em DO block idempotente', () => {
    const sql = [
      'DO $$ BEGIN',
      '  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = \'x_range\') THEN',
      '    ALTER TABLE "X" ADD CONSTRAINT "x_range" CHECK ("v" >= 0) NOT VALID;',
      '  END IF;',
      'END $$;',
      'ALTER TABLE "X" VALIDATE CONSTRAINT "x_range";',
    ].join('\n');
    expect(findRiskyStatements(sql)).toEqual([]);
  });

  it('reprova CREATE INDEX sem CONCURRENTLY em tabela preexistente, aceita CONCURRENTLY e tabela nova', () => {
    expect(
      findRiskyStatements('CREATE INDEX "Activity_createdAt_idx" ON "Activity"("createdAt");'),
    ).toHaveLength(1);
    expect(
      findRiskyStatements(
        'CREATE INDEX CONCURRENTLY "Activity_createdAt_idx" ON "Activity"("createdAt");',
      ),
    ).toEqual([]);
    expect(
      findRiskyStatements(
        'CREATE TABLE "Nova" ("id" TEXT);\nCREATE INDEX "Nova_id_idx" ON "Nova"("id");',
      ),
    ).toEqual([]);
  });

  it('reprova RENAME, ALTER COLUMN TYPE, TRUNCATE e DELETE/UPDATE sem WHERE', () => {
    expect(findRiskyStatements('ALTER TABLE "A" RENAME COLUMN "x" TO "y";')).toHaveLength(1);
    expect(
      findRiskyStatements('ALTER TABLE "A" ALTER COLUMN "x" TYPE INTEGER;'),
    ).toHaveLength(1);
    expect(findRiskyStatements('TRUNCATE TABLE "A";')).toHaveLength(1);
    expect(findRiskyStatements('DELETE FROM "A";')).toHaveLength(1);
    expect(findRiskyStatements('UPDATE "A" SET "x" = 1;')).toHaveLength(1);
    expect(findRiskyStatements('DELETE FROM "A" WHERE "id" = \'1\';')).toEqual([]);
    expect(findRiskyStatements('UPDATE "A" SET "x" = 1 WHERE "id" = \'1\';')).toEqual([]);
  });

  it('gate só julga migration nova: aplicada até o corte não é rejulgada', () => {
    const risky =
      'ALTER TABLE "FeatureFlag" ADD CONSTRAINT "c" CHECK ("rolloutPercentage" >= 0);';
    const { migrationsDir } = makeTree({
      '20261217010000_feature_flag_rollout_percentage_check': risky,
      '20270102000000_nova_constraint': risky,
    });
    const results = auditMigrations(migrationsDir);
    const applied = results.find((r) => r.migrationName.startsWith('20261217'));
    const fresh = results.find((r) => r.migrationName.startsWith('20270102'));
    expect(applied?.passed).toBe(true);
    expect(fresh?.passed).toBe(false);
    expect(fresh?.destructiveQueries).toHaveLength(1);
  });
});

describe('findRiskyStatements — furos Manuela 127 (2027-01-02)', () => {
  it('reprova CREATE INDEX com nome não-quotado em tabela preexistente', () => {
    expect(
      findRiskyStatements('CREATE INDEX idx_lead_org ON "Lead" ("organizationId");'),
    ).toHaveLength(1);
    expect(
      findRiskyStatements(
        'CREATE UNIQUE INDEX IF NOT EXISTS idx_lead_org ON "Lead" ("organizationId");',
      ),
    ).toHaveLength(1);
    expect(findRiskyStatements('CREATE INDEX ON "Lead" ("organizationId");')).toHaveLength(1);
  });

  it('schema-qualificado não isenta tabela preexistente nem bloqueia tabela nova', () => {
    expect(
      findRiskyStatements(
        'CREATE TABLE "public"."Bar" ("id" TEXT);\nCREATE INDEX "i" ON "public"."Lead" ("id");',
      ),
    ).toHaveLength(1);
    expect(
      findRiskyStatements(
        'CREATE TABLE "public"."Bar" ("id" TEXT);\nCREATE INDEX "i" ON "public"."Bar" ("id");',
      ),
    ).toEqual([]);
    expect(
      findRiskyStatements('CREATE INDEX idx ON public."Lead" ("id");'),
    ).toHaveLength(1);
  });
});
