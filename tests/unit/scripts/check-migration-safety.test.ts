import { describe, expect, it } from 'vitest';
import {
  auditMigrationSql,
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
  });

  it('detecta DROP multilinha que escapava da varredura linha-a-linha', () => {
    const r = auditMigrationSql(NEW, 'ALTER TABLE "Lead"\n  DROP COLUMN "legacy";');
    expect(r.destructiveQueries).toHaveLength(1);
    expect(r.passed).toBe(false);
  });

  it('DROP CONSTRAINT IF EXISTS em migration nova é destrutivo (sem isenção)', () => {
    const r = auditMigrationSql(
      NEW,
      'ALTER TABLE "Activity" DROP CONSTRAINT IF EXISTS "Activity_leadId_fkey";',
    );
    expect(r.passed).toBe(false);
  });

  it('migration antiga com DROP CONSTRAINT IF EXISTS segue no regime legado', () => {
    const r = auditMigrationSql(
      OLD,
      'ALTER TABLE "Activity" DROP CONSTRAINT IF EXISTS "Activity_leadId_fkey";',
    );
    expect(r.passed).toBe(true);
  });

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
  });

  it('exige guardas de idempotência em migration nova', () => {
    const bad = auditMigrationSql(
      NEW,
      'CREATE TABLE "Foo" (id text); CREATE INDEX "Foo_id_idx" ON "Foo"(id); ALTER TABLE "Foo" ADD COLUMN "bar" text;',
    );
    expect(bad.idempotenceViolations.length).toBeGreaterThanOrEqual(3);
    expect(bad.passed).toBe(false);

    const good = auditMigrationSql(
      NEW,
      'CREATE TABLE IF NOT EXISTS "Foo" (id text); CREATE INDEX IF NOT EXISTS "Foo_id_idx" ON "Foo"(id); ALTER TABLE "Foo" ADD COLUMN IF NOT EXISTS "bar" text;',
    );
    expect(good.idempotenceViolations).toHaveLength(0);
    expect(good.passed).toBe(true);
  });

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
  });

  it('TRUNCATE/DELETE sem WHERE em migration nova exige rollback guardado', () => {
    expect(auditMigrationSql(NEW, 'TRUNCATE "Foo";').passed).toBe(false);
    expect(auditMigrationSql(NEW, 'DELETE FROM "Foo";').passed).toBe(false);
    expect(auditMigrationSql(NEW, 'DELETE FROM "Foo" WHERE id IS NULL;').passed).toBe(true);
    // Trigger BEFORE TRUNCATE (proteção) não é comando destrutivo.
    expect(
      auditMigrationSql(NEW, 'CREATE TRIGGER t BEFORE TRUNCATE ON "Foo" FOR EACH STATEMENT EXECUTE FUNCTION f();').passed,
    ).toBe(true);
  });
});
