import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  GLOBAL_CATALOG_TABLES,
  KNOWN_OPEN_CATALOG_WRITE_FINDINGS,
  analyzeRlsState,
  catalogWriteViolations,
  tenantTableViolations,
} from '../../../scripts/security/rls-policy-analysis.js';

// DEM-20261211-014 — o gate estático passa a validar o CONTEÚDO das policies (estado final das
// migrations), não só a existência de ENABLE + CREATE POLICY.

const GOOD = `
ALTER TABLE "Thing" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Thing" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_policy ON "Thing" FOR ALL
  USING (current_setting('app.current_tenant_id', TRUE) = "organizationId" OR current_setting('app.bypass_rls', TRUE) = 'on')
  WITH CHECK (current_setting('app.current_tenant_id', TRUE) = "organizationId");
`;

describe('analyzeRlsState / tenantTableViolations', () => {
  it('sucesso: tabela com ENABLE + FORCE + policy por tenant não tem violações', () => {
    expect(tenantTableViolations(analyzeRlsState(GOOD).get('Thing'))).toEqual([]);
  });

  it('falha: policy USING (true) em tabela tenant é rejeitada', () => {
    const sql = `${GOOD}
DROP POLICY IF EXISTS tenant_isolation_policy ON "Thing";
CREATE POLICY open_policy ON "Thing" FOR ALL USING (true) WITH CHECK (true);`;
    const v = tenantTableViolations(analyzeRlsState(sql).get('Thing'));
    expect(v).toHaveLength(1);
    expect(v[0]).toContain('open_policy');
  });

  it('falha: só WITH CHECK (true) (escrita aberta) também é rejeitado', () => {
    const sql = `${GOOD}
CREATE POLICY open_write ON "Thing" FOR INSERT WITH CHECK (true);`;
    expect(tenantTableViolations(analyzeRlsState(sql).get('Thing')).join(' ')).toContain('open_write');
  });

  it('falha: SELECT USING (true) em tabela tenant vaza leitura entre tenants', () => {
    const sql = `${GOOD}
CREATE POLICY read_all ON "Thing" FOR SELECT USING (true);`;
    expect(tenantTableViolations(analyzeRlsState(sql).get('Thing')).join(' ')).toContain('read_all');
  });

  it('falha: sem FORCE ROW LEVEL SECURITY', () => {
    const sql = GOOD.replace('ALTER TABLE "Thing" FORCE ROW LEVEL SECURITY;', '');
    expect(tenantTableViolations(analyzeRlsState(sql).get('Thing')).join(' ')).toContain('FORCE');
  });

  it('falha: NO FORCE posterior desfaz o FORCE (estado final, não presença)', () => {
    const sql = `${GOOD}\nALTER TABLE "Thing" NO FORCE ROW LEVEL SECURITY;`;
    expect(tenantTableViolations(analyzeRlsState(sql).get('Thing')).join(' ')).toContain('FORCE');
  });

  it('falha: DISABLE posterior desfaz o ENABLE', () => {
    const sql = `${GOOD}\nALTER TABLE "Thing" DISABLE ROW LEVEL SECURITY;`;
    expect(tenantTableViolations(analyzeRlsState(sql).get('Thing')).join(' ')).toContain('ENABLE');
  });

  it('falha: tabela sem estado algum e tabela sem policy', () => {
    expect(tenantTableViolations(undefined)).toEqual(['sem ENABLE ROW LEVEL SECURITY']);
    const onlyEnabled = 'ALTER TABLE "T" ENABLE ROW LEVEL SECURITY; ALTER TABLE "T" FORCE ROW LEVEL SECURITY;';
    expect(tenantTableViolations(analyzeRlsState(onlyEnabled).get('T'))).toEqual(['sem CREATE POLICY']);
  });

  it('sucesso: policy aberta que foi DROPada depois não conta (ordem das migrations)', () => {
    const sql = `
ALTER TABLE "T" ENABLE ROW LEVEL SECURITY; ALTER TABLE "T" FORCE ROW LEVEL SECURITY;
CREATE POLICY old ON "T" FOR ALL USING (true) WITH CHECK (true);
DROP POLICY old ON "T";
CREATE POLICY tenant_isolation_policy ON "T" FOR ALL USING ("organizationId" = current_setting('app.current_tenant_id', TRUE));`;
    expect(tenantTableViolations(analyzeRlsState(sql).get('T'))).toEqual([]);
  });

  it('ignora "true" em comentários e reconhece CREATE POLICY dentro de bloco DO $$', () => {
    const sql = `
-- USING (true) era assim antes
ALTER TABLE "T" ENABLE ROW LEVEL SECURITY; ALTER TABLE "T" FORCE ROW LEVEL SECURITY;
DO $$ BEGIN
  CREATE POLICY tenant_isolation_policy ON "T" FOR ALL USING (current_setting('app.current_tenant_id', TRUE) = "organizationId");
END $$;`;
    expect(tenantTableViolations(analyzeRlsState(sql).get('T'))).toEqual([]);
  });

  it('RENAME TO move o estado para o novo nome', () => {
    const sql = `${GOOD}\nALTER TABLE "Thing" RENAME TO "Renamed";`;
    const state = analyzeRlsState(sql);
    expect(state.has('Thing')).toBe(false);
    expect(tenantTableViolations(state.get('Renamed'))).toEqual([]);
  });
});

describe('estado final real das migrations do repositório', () => {
  it('nenhuma tabela com organizationId/tenantId tem policy (true) ou falta FORCE', () => {
    const dir = join(process.cwd(), 'prisma', 'migrations');
    const sql = readdirSync(dir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort()
      .map((n) => readFileSync(join(dir, n, 'migration.sql'), 'utf8'))
      .join('\n');
    const state = analyzeRlsState(sql);
    const schema = readFileSync(join(process.cwd(), 'prisma', 'schema.prisma'), 'utf8');
    const failures: string[] = [];
    for (const m of schema.matchAll(/^model\s+(\w+)\s*\{([\s\S]*?)^\}/gm)) {
      if (!/^\s*(organizationId|tenantId)\s+\w+/m.test(m[2])) continue;
      const table = m[2].match(/@@map\("([^"]+)"\)/)?.[1] ?? m[1];
      if (['user', 'session', 'account', 'verification'].includes(table)) continue;
      for (const v of tenantTableViolations(state.get(table))) failures.push(`${table}: ${v}`);
    }
    expect(failures).toEqual([]);
  });
});

// DEM-20261211-006(a) — catálogos globais: leitura (true) ok, escrita (true) não.
function allMigrationsSql(): string {
  const dir = join(process.cwd(), 'prisma', 'migrations');
  return readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort()
    .map((n) => readFileSync(join(dir, n, 'migration.sql'), 'utf8'))
    .join('\n');
}

describe('catalogWriteViolations (catálogos globais)', () => {
  const OK = `
ALTER TABLE "Plan" ENABLE ROW LEVEL SECURITY; ALTER TABLE "Plan" FORCE ROW LEVEL SECURITY;
CREATE POLICY catalog_read ON "Plan" FOR SELECT USING (true);
CREATE POLICY catalog_insert ON "Plan" FOR INSERT WITH CHECK (app_is_platform_catalog_writer());
CREATE POLICY catalog_update ON "Plan" FOR UPDATE USING (app_is_platform_catalog_writer()) WITH CHECK (app_is_platform_catalog_writer());
CREATE POLICY catalog_delete ON "Plan" FOR DELETE USING (app_is_platform_catalog_writer());`;

  it('sucesso: leitura global + escrita restrita não tem violação', () => {
    expect(catalogWriteViolations(analyzeRlsState(OK).get('Plan'))).toEqual([]);
  });

  it('falha: FOR ALL USING (true) WITH CHECK (true) é rejeitado', () => {
    const sql = `${OK}\nCREATE POLICY global_catalog_policy ON "Plan" FOR ALL USING (true) WITH CHECK (true);`;
    expect(catalogWriteViolations(analyzeRlsState(sql).get('Plan')).join(' ')).toContain('global_catalog_policy');
  });

  it('falha: INSERT WITH CHECK (true) isolado é rejeitado', () => {
    const sql = `${OK}\nCREATE POLICY w ON "Plan" FOR INSERT WITH CHECK (true);`;
    expect(catalogWriteViolations(analyzeRlsState(sql).get('Plan')).join(' ')).toContain('"w"');
  });

  it('falha: sem FORCE', () => {
    const sql = OK.replace('ALTER TABLE "Plan" FORCE ROW LEVEL SECURITY;', '');
    expect(catalogWriteViolations(analyzeRlsState(sql).get('Plan')).join(' ')).toContain('FORCE');
  });

  it('estado ATUAL das migrations: os 9 catálogos têm escrita (true) e estão em KNOWN_OPEN (achado aberto rastreado)', () => {
    const state = analyzeRlsState(allMigrationsSql());
    const open = GLOBAL_CATALOG_TABLES.filter((t) => catalogWriteViolations(state.get(t)).length > 0);
    expect([...open].sort()).toEqual([...KNOWN_OPEN_CATALOG_WRITE_FINDINGS].sort());
  });

  it('a migration PROPOSTA (handoff 13→12) zera os achados de todos os 9 catálogos', () => {
    const proposal = readFileSync(
      join(process.cwd(), '.agents/handoffs/onda-dem-20261211/13-para-12-catalog-write-policy.sql'),
      'utf8',
    );
    const state = analyzeRlsState(`${allMigrationsSql()}\n${proposal}`);
    for (const t of GLOBAL_CATALOG_TABLES) {
      expect(catalogWriteViolations(state.get(t)), t).toEqual([]);
      expect([...(state.get(t)?.policies.keys() ?? [])].sort(), t).toEqual([
        'catalog_delete',
        'catalog_insert',
        'catalog_read',
        'catalog_update',
      ]);
    }
  });
});
