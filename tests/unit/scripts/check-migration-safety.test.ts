import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { auditMigrationHygiene, auditMigrations } from '../../../scripts/db/check-migration-safety';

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
import { describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import {
  auditMigrationSql,
  auditMigrations,
  hasGuardedRollbackBlock,
  isNewMigration,
} from '../../../scripts/db/check-migration-safety';
const NEW = '20261216000000_nova_migration';
const OLD = '20261120120000_onda2_soft_delete_activity_timeline';
describe('check-migration-safety — idempotência/rollback guardado (Vera 12)', () => {
  it('classifica migration nova pelo cutoff prospectivo', () => {
    expect(isNewMigration(NEW)).toBe(true);
    expect(isNewMigration(OLD)).toBe(false);
    expect(isNewMigration('sem-timestamp')).toBe(false);
  it('detecta DROP multilinha que escapava da varredura linha-a-linha', () => {
    const r = auditMigrationSql(NEW, 'ALTER TABLE "Lead"\n  DROP COLUMN "legacy";');
    expect(r.destructiveQueries).toHaveLength(1);
    expect(r.passed).toBe(false);
  it('DROP CONSTRAINT IF EXISTS em migration nova é destrutivo (sem isenção)', () => {
    const r = auditMigrationSql(
      NEW,
      'ALTER TABLE "Activity" DROP CONSTRAINT IF EXISTS "Activity_leadId_fkey";',
    );
    expect(r.passed).toBe(false);
  it('migration antiga com DROP CONSTRAINT IF EXISTS segue no regime legado', () => {
    const r = auditMigrationSql(
      OLD,
      'ALTER TABLE "Activity" DROP CONSTRAINT IF EXISTS "Activity_leadId_fkey";',
    );
    expect(r.passed).toBe(true);
  it('marcador -- ROLLBACK: vazio não passa; plano real passa', () => {
    const empty = auditMigrationSql(NEW, '-- ROLLBACK:\nDROP TABLE "Foo";');
    expect(empty.hasRollbackBlock).toBe(true);
    expect(empty.hasGuardedRollbackBlock).toBe(false);
    expect(empty.passed).toBe(false);
    const guarded = auditMigrationSql(
      NEW,
      '-- ROLLBACK: restaurar do snapshot pré-deploy e recriar "Foo" via migration corretiva.\nDROP TABLE "Foo";',
    );
    expect(guarded.hasGuardedRollbackBlock).toBe(true);
    expect(guarded.passed).toBe(true);
    expect(hasGuardedRollbackBlock('-- ROLLBACK: curto\nDROP TABLE "Foo";')).toBe(false);
  it('exige guardas de idempotência em migration nova', () => {
    const bad = auditMigrationSql(
      NEW,
      'CREATE TABLE "Foo" (id text); CREATE INDEX "Foo_id_idx" ON "Foo"(id); ALTER TABLE "Foo" ADD COLUMN "bar" text;',
    );
    expect(bad.idempotenceViolations.length).toBeGreaterThanOrEqual(3);
    expect(bad.passed).toBe(false);
    const good = auditMigrationSql(
      NEW,
      'CREATE TABLE IF NOT EXISTS "Foo" (id text PRIMARY KEY); CREATE INDEX IF NOT EXISTS "Foo_id_idx" ON "Foo"(id); ALTER TABLE "Foo" ADD COLUMN IF NOT EXISTS "bar" text;',
    );
    expect(good.idempotenceViolations).toHaveLength(0);
    expect(good.passed).toBe(true);
  it('CREATE TYPE/POLICY sem guarda de re-execução reprova', () => {
    const bad = auditMigrationSql(
      NEW,
      'CREATE TYPE "Status" AS ENUM (\'a\'); CREATE POLICY "tenant_isolation" ON "Foo" USING (true);',
    );
    expect(bad.idempotenceViolations.length).toBeGreaterThanOrEqual(2);
    expect(bad.passed).toBe(false);
    const good = auditMigrationSql(
      NEW,
      'DO $$ BEGIN CREATE TYPE "Status" AS ENUM (\'a\'); EXCEPTION WHEN duplicate_object THEN NULL; END $$; DROP POLICY IF EXISTS "tenant_isolation" ON "Foo"; CREATE POLICY "tenant_isolation" ON "Foo" USING (true);',
    );
    expect(good.idempotenceViolations).toHaveLength(0);
    expect(good.passed).toBe(true);
  it('TRUNCATE/DELETE sem WHERE em migration nova exige rollback guardado', () => {
    expect(auditMigrationSql(NEW, 'TRUNCATE "Foo";').passed).toBe(false);
    expect(auditMigrationSql(NEW, 'DELETE FROM "Foo";').passed).toBe(false);
    expect(auditMigrationSql(NEW, 'DELETE FROM "Foo" WHERE id IS NULL;').passed).toBe(true);
    // Trigger BEFORE TRUNCATE (proteção) não é comando destrutivo.
    expect(
      auditMigrationSql(NEW, 'DROP TRIGGER IF EXISTS t ON "Foo"; CREATE TRIGGER t BEFORE TRUNCATE ON "Foo" FOR EACH STATEMENT EXECUTE FUNCTION f();').passed,
    ).toBe(true);
  it('guardas de re-execução: FUNCTION/VIEW/TRIGGER/ADD VALUE/INSERT', () => {
    expect(auditMigrationSql(NEW, 'CREATE FUNCTION f() RETURNS void AS $$ BEGIN END $$ LANGUAGE plpgsql;').passed).toBe(false);
    expect(auditMigrationSql(NEW, 'CREATE OR REPLACE FUNCTION f() RETURNS void AS $$ BEGIN END $$ LANGUAGE plpgsql;').passed).toBe(true);
    expect(auditMigrationSql(NEW, 'CREATE VIEW v AS SELECT 1;').passed).toBe(false);
    expect(auditMigrationSql(NEW, 'CREATE OR REPLACE VIEW v AS SELECT 1;').passed).toBe(true);
    expect(auditMigrationSql(NEW, 'CREATE TRIGGER t BEFORE UPDATE ON "Foo" FOR EACH ROW EXECUTE FUNCTION f();').passed).toBe(false);
    expect(auditMigrationSql(NEW, 'DROP TRIGGER IF EXISTS t ON "Foo"; CREATE TRIGGER t BEFORE UPDATE ON "Foo" FOR EACH ROW EXECUTE FUNCTION f();').passed).toBe(true);
    expect(auditMigrationSql(NEW, "ALTER TYPE \"Status\" ADD VALUE 'x';").passed).toBe(false);
    expect(auditMigrationSql(NEW, "ALTER TYPE \"Status\" ADD VALUE IF NOT EXISTS 'x';").passed).toBe(true);
    expect(auditMigrationSql(NEW, 'INSERT INTO "Foo" (id) VALUES (1);').passed).toBe(false);
    expect(auditMigrationSql(NEW, 'INSERT INTO "Foo" (id) VALUES (1) ON CONFLICT (id) DO NOTHING;').passed).toBe(true);
  it('guardas de rollout: CONCURRENTLY, ADD CONSTRAINT sem NOT VALID, UPDATE sem WHERE', () => {
    expect(auditMigrationSql(NEW, 'CREATE INDEX CONCURRENTLY IF NOT EXISTS "i" ON "Foo"(id);').passed).toBe(false);
    expect(auditMigrationSql(NEW, 'ALTER TABLE "Foo" ADD CONSTRAINT "Foo_check" CHECK (id > 0);').passed).toBe(false);
    expect(auditMigrationSql(NEW, "SET LOCAL lock_timeout = '5s'; ALTER TABLE \"Foo\" ADD CONSTRAINT \"Foo_check\" CHECK (id > 0) NOT VALID; ALTER TABLE \"Foo\" VALIDATE CONSTRAINT \"Foo_check\";").passed).toBe(true);
    // Tabela criada na mesma migration está vazia: FK direta é segura.
    expect(auditMigrationSql(NEW, 'CREATE TABLE IF NOT EXISTS "Bar" (id text PRIMARY KEY); ALTER TABLE "Bar" ADD CONSTRAINT "Bar_fk" FOREIGN KEY (id) REFERENCES "Foo"(id);').passed).toBe(true);
    expect(auditMigrationSql(NEW, 'UPDATE "Foo" SET bar = 1;').passed).toBe(false);
    expect(auditMigrationSql(NEW, '-- BATCH: backfill em lotes de 1000 por id, uma transacao por lote\nUPDATE "Foo" SET bar = 1 WHERE bar IS NULL;').passed).toBe(true);
  it('comentário inline com DROP não é falso-positivo', () => {
    expect(auditMigrationSql(NEW, 'SELECT 1; -- DROP TABLE "Foo" (exemplo no comentário)').passed).toBe(true);
  it('migration nova sem migration.sql ou com timestamp duplicado reprova', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mig-safety-'));
    mkdirSync(join(dir, '20261216000000_sem_sql'));
    mkdirSync(join(dir, '20261217000000_a'));
    mkdirSync(join(dir, '20261217000000_b'));
    writeFileSync(join(dir, '20261217000000_a', 'migration.sql'), 'SELECT 1;');
    writeFileSync(join(dir, '20261217000000_b', 'migration.sql'), 'SELECT 1;');
    const results = auditMigrations(dir);
    expect(results).toHaveLength(3);
    expect(results.every((r) => !r.passed)).toBe(true);
  it('B-05: ADD COLUMN NOT NULL em tabela existente reprova; tabela nova isenta', () => {
    expect(
      auditMigrationSql(NEW, 'SET LOCAL lock_timeout = \'5s\'; ALTER TABLE "Lead" ADD COLUMN IF NOT EXISTS "processedAt" timestamptz NOT NULL DEFAULT now();').passed,
    ).toBe(false);
    expect(
      auditMigrationSql(NEW, 'SET LOCAL lock_timeout = \'5s\'; ALTER TABLE "Lead" ADD COLUMN IF NOT EXISTS "processedAt" timestamptz;').passed,
    ).toBe(true);
    expect(
      auditMigrationSql(NEW, 'CREATE TABLE IF NOT EXISTS "Nova" (id text NOT NULL PRIMARY KEY); ALTER TABLE "Nova" ADD COLUMN IF NOT EXISTS "x" text NOT NULL;').passed,
    ).toBe(true);
  it('guardas transacionais e lock_timeout', () => {
    expect(auditMigrationSql(NEW, 'BEGIN; SELECT 1; COMMIT;').passed).toBe(false);
    expect(auditMigrationSql(NEW, 'VACUUM "Lead";').passed).toBe(false);
    expect(auditMigrationSql(NEW, 'ALTER TABLE "Lead" ADD COLUMN IF NOT EXISTS "x" text;').passed).toBe(false);
    expect(
      auditMigrationSql(NEW, "SET LOCAL lock_timeout = '5s'; ALTER TABLE \"Lead\" ADD COLUMN IF NOT EXISTS \"x\" text;").passed,
    ).toBe(true);
  it('literal/corpo de função com DROP não é falso-positivo; EXECUTE dinâmico é destrutivo', () => {
    expect(
      auditMigrationSql(NEW, "INSERT INTO \"Foo\" (id, note) VALUES (1, 'DROP TABLE x') ON CONFLICT (id) DO NOTHING;").passed,
    ).toBe(true);
    expect(
      auditMigrationSql(NEW, 'CREATE OR REPLACE FUNCTION f() RETURNS void AS $$ BEGIN RAISE NOTICE \'DROP TABLE x\'; END $$ LANGUAGE plpgsql;').passed,
    ).toBe(true);
    expect(
      auditMigrationSql(NEW, "DO $$ BEGIN EXECUTE 'DROP TABLE \"Foo\"'; END $$;").passed,
    ).toBe(false);
  it('unique index em tabela existente exige plano DEDUP; tabela nova isenta', () => {
    expect(
      auditMigrationSql(NEW, 'CREATE UNIQUE INDEX IF NOT EXISTS "Lead_email_key" ON "Lead"("email");').passed,
    ).toBe(false);
    expect(
      auditMigrationSql(NEW, '-- DEDUP: pre-checagem de duplicados por email executada e saneada antes do deploy\n-- INDEX-LOCK: tabela pequena, janela de deploy aceita o bloqueio breve de escrita\nCREATE UNIQUE INDEX IF NOT EXISTS "Lead_email_key" ON "Lead"("email");').passed,
    ).toBe(true);
    expect(
      auditMigrationSql(NEW, 'CREATE TABLE IF NOT EXISTS "Nova" (id text PRIMARY KEY); CREATE UNIQUE INDEX IF NOT EXISTS "Nova_id_key" ON "Nova"(id);').passed,
    ).toBe(true);
  it('ADD PRIMARY KEY exige USING INDEX; DROP DEFAULT exige rollback guardado; migration vazia reprova', () => {
    expect(
      auditMigrationSql(NEW, "SET LOCAL lock_timeout = '5s'; ALTER TABLE \"Foo\" ADD PRIMARY KEY (id);").passed,
    ).toBe(false);
    expect(
      auditMigrationSql(NEW, "SET LOCAL lock_timeout = '5s'; ALTER TABLE \"Foo\" ADD CONSTRAINT \"Foo_pkey\" PRIMARY KEY USING INDEX \"Foo_id_key\";").passed,
    ).toBe(true);
    expect(
      auditMigrationSql(NEW, "SET LOCAL lock_timeout = '5s'; ALTER TABLE \"Foo\" ALTER COLUMN \"x\" DROP DEFAULT;").passed,
    ).toBe(false);
    expect(auditMigrationSql(NEW, '-- só comentário, nenhum statement').passed).toBe(false);
  it('DROP POLICY sem recriação, DISABLE RLS e GRANT ALL exigem rollback guardado', () => {
    expect(auditMigrationSql(NEW, 'DROP POLICY IF EXISTS "tenant_isolation" ON "Lead";').passed).toBe(false);
    expect(
      auditMigrationSql(NEW, 'DROP POLICY IF EXISTS "tenant_isolation" ON "Lead"; CREATE POLICY "tenant_isolation" ON "Lead" USING (true);').passed,
    ).toBe(true);
    expect(auditMigrationSql(NEW, 'ALTER TABLE "Lead" DISABLE ROW LEVEL SECURITY;').passed).toBe(false);
    expect(auditMigrationSql(NEW, 'GRANT ALL ON TABLE "Lead" TO app;').passed).toBe(false);
  it('FK inline em ADD COLUMN e RESTART de sequence reprovam sem plano', () => {
    expect(
      auditMigrationSql(NEW, "SET LOCAL lock_timeout = '5s'; ALTER TABLE \"Lead\" ADD COLUMN IF NOT EXISTS \"companyId\" text REFERENCES \"Company\"(id);").passed,
    ).toBe(false);
    expect(auditMigrationSql(NEW, 'ALTER SEQUENCE "Lead_id_seq" RESTART WITH 1;').passed).toBe(false);
  it('CREATE INDEX em tabela existente exige aceite INDEX-LOCK', () => {
    expect(
      auditMigrationSql(NEW, 'CREATE INDEX IF NOT EXISTS "Lead_org_idx" ON "Lead"("organizationId");').passed,
    ).toBe(false);
    expect(
      auditMigrationSql(NEW, '-- INDEX-LOCK: indice pequeno, janela de deploy aceita bloqueio breve de escrita\nCREATE INDEX IF NOT EXISTS "Lead_org_idx" ON "Lead"("organizationId");').passed,
    ).toBe(true);
  it('CREATE TABLE sem PK e timestamp sem timezone reprovam', () => {
    expect(auditMigrationSql(NEW, 'CREATE TABLE IF NOT EXISTS "Nova" (id text NOT NULL);').passed).toBe(false);
    expect(
      auditMigrationSql(NEW, 'CREATE TABLE IF NOT EXISTS "Nova" (id text NOT NULL, CONSTRAINT "Nova_pkey" PRIMARY KEY (id));').passed,
    ).toBe(true);
    expect(
      auditMigrationSql(NEW, "SET LOCAL lock_timeout = '5s'; ALTER TABLE \"Lead\" ADD COLUMN IF NOT EXISTS \"processedAt\" timestamp;").passed,
    ).toBe(false);
    expect(
      auditMigrationSql(NEW, "SET LOCAL lock_timeout = '5s'; ALTER TABLE \"Lead\" ADD COLUMN IF NOT EXISTS \"processedAt\" timestamptz;").passed,
    ).toBe(true);
  it('DEFAULT volátil, CTAS e backfill sem BATCH reprovam', () => {
    expect(
      auditMigrationSql(NEW, "SET LOCAL lock_timeout = '5s'; ALTER TABLE \"Lead\" ADD COLUMN IF NOT EXISTS \"uuid\" text DEFAULT gen_random_uuid();").passed,
    ).toBe(false);
    expect(auditMigrationSql(NEW, 'CREATE TABLE IF NOT EXISTS "Copia" AS SELECT * FROM "Lead";').passed).toBe(false);
    expect(auditMigrationSql(NEW, 'UPDATE "Lead" SET "processedAt" = now() WHERE "processedAt" IS NULL;').passed).toBe(false);
    expect(
      auditMigrationSql(NEW, '-- BATCH: backfill em lotes de 5000 por id entre deploys, fora da transacao\nUPDATE "Lead" SET "processedAt" = now() WHERE "processedAt" IS NULL;').passed,
    ).toBe(true);
  it('serial em ADD COLUMN, SET search_path sem LOCAL e DROP EXTENSION reprovam', () => {
    expect(
      auditMigrationSql(NEW, "SET LOCAL lock_timeout = '5s'; ALTER TABLE \"Lead\" ADD COLUMN IF NOT EXISTS \"seq\" bigserial;").passed,
    ).toBe(false);
    expect(auditMigrationSql(NEW, "SET search_path TO tenant_a; SELECT 1;").passed).toBe(false);
    expect(auditMigrationSql(NEW, "SET LOCAL search_path TO public; SELECT 1;").passed).toBe(true);
    expect(auditMigrationSql(NEW, 'DROP EXTENSION IF EXISTS pgcrypto;').passed).toBe(false);
  it('GENERATED STORED, FOREIGN TABLE e CLUSTER reprovam', () => {
    expect(
      auditMigrationSql(NEW, "SET LOCAL lock_timeout = '5s'; ALTER TABLE \"Lead\" ADD COLUMN IF NOT EXISTS \"score\" int GENERATED ALWAYS AS (1) STORED;").passed,
    ).toBe(false);
    expect(auditMigrationSql(NEW, 'CREATE FOREIGN TABLE "Ext" (id text) SERVER remote;').passed).toBe(false);
    expect(auditMigrationSql(NEW, 'CLUSTER "Lead" USING "Lead_pkey";').passed).toBe(false);
  it('UNLOGGED, REPLICA IDENTITY NOTHING e PUBLICATION reprovam', () => {
    expect(auditMigrationSql(NEW, 'CREATE UNLOGGED TABLE IF NOT EXISTS "Tmp" (id text PRIMARY KEY);').passed).toBe(false);
    expect(auditMigrationSql(NEW, 'ALTER TABLE "Lead" REPLICA IDENTITY NOTHING;').passed).toBe(false);
    expect(auditMigrationSql(NEW, 'CREATE PUBLICATION pub FOR ALL TABLES;').passed).toBe(false);
    expect(auditMigrationSql(NEW, "ALTER SYSTEM SET max_connections = 200;").passed).toBe(false);
  it('PARTITION, EVENT TRIGGER e TABLESPACE reprovam sem plano', () => {
    expect(auditMigrationSql(NEW, 'ALTER TABLE "Lead" ATTACH PARTITION "Lead_2026" FOR VALUES IN (2026);').passed).toBe(false);
    expect(auditMigrationSql(NEW, 'CREATE EVENT TRIGGER ddl_guard ON ddl_command_end EXECUTE FUNCTION f();').passed).toBe(false);
    expect(auditMigrationSql(NEW, 'ALTER TABLE "Lead" SET TABLESPACE fast;').passed).toBe(false);
  });
});
