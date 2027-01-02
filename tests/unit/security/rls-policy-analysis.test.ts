import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  analyzeRlsState,
  globalTableViolations,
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

describe('globalTableViolations (FIX-RLS-TENANT-20261215)', () => {
  it('falha: catálogo global com FOR ALL USING/WITH CHECK (true) permite escrita de qualquer tenant', () => {
    const sql = `
ALTER TABLE "Plan" ENABLE ROW LEVEL SECURITY; ALTER TABLE "Plan" FORCE ROW LEVEL SECURITY;
CREATE POLICY "Global Write Plan" ON "Plan" FOR ALL USING (true) WITH CHECK (true);`;
    expect(globalTableViolations(analyzeRlsState(sql).get('Plan')).join(' ')).toContain('Global Write Plan');
  });

  it('sucesso: leitura aberta + escrita só sob bypass explícito', () => {
    const sql = `
ALTER TABLE "Plan" ENABLE ROW LEVEL SECURITY; ALTER TABLE "Plan" FORCE ROW LEVEL SECURITY;
CREATE POLICY global_catalog_read ON "Plan" FOR SELECT USING (true);
CREATE POLICY global_catalog_write ON "Plan" FOR ALL
  USING (current_setting('app.bypass_rls', TRUE) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', TRUE) = 'on');`;
    expect(globalTableViolations(analyzeRlsState(sql).get('Plan'))).toEqual([]);
  });

  it('falha: INSERT WITH CHECK (true) em tabela global', () => {
    const sql = `
ALTER TABLE "Integration" ENABLE ROW LEVEL SECURITY; ALTER TABLE "Integration" FORCE ROW LEVEL SECURITY;
CREATE POLICY open_insert ON "Integration" FOR INSERT WITH CHECK (true);`;
    expect(globalTableViolations(analyzeRlsState(sql).get('Integration')).join(' ')).toContain('open_insert');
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
      const table = m[2].match(/@@map\("([^"]+)"\)/)?.[1] ?? m[1];
      if (['user', 'session', 'account', 'verification'].includes(table)) continue;
      if (!/^\s*(organizationId|tenantId)\s+\w+/m.test(m[2])) {
        for (const v of globalTableViolations(state.get(table))) failures.push(`${table}: ${v}`);
        continue;
      }
      for (const v of tenantTableViolations(state.get(table))) failures.push(`${table}: ${v}`);
    }
    expect(failures).toEqual([]);
  });

  // FIX-RLS-TENANT-2-20261215 (Nilo 13): todo model da allowlist de bypass em produção
  // precisa ter cláusula app.bypass_rls na policy vigente — senão o bypass setado pela
  // extensão Prisma é inócuo e o fluxo de bootstrap quebra só em produção.
  // O inverso (policy com bypass fora da allowlist) é resíduo conhecido: em produção o
  // bypass nunca é setado para esses models (resolveBypassRls), e fora de produção os
  // fixtures de integração dependem dele — remover exige decisão arquitetural própria.
  it('allowlist de bypass (produção) é subconjunto das policies com cláusula bypass', () => {
    const dir = join(process.cwd(), 'prisma', 'migrations');
    const sql = readdirSync(dir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort()
      .map((n) => readFileSync(join(dir, n, 'migration.sql'), 'utf8'))
      .join('\n');
    const state = analyzeRlsState(sql);
    const schema = readFileSync(join(process.cwd(), 'prisma', 'schema.prisma'), 'utf8');
    const tableToModel = new Map<string, string>();
    for (const m of schema.matchAll(/^model\s+(\w+)\s*\{([\s\S]*?)^\}/gm)) {
      tableToModel.set(m[2].match(/@@map\("([^"]+)"\)/)?.[1] ?? m[1], m[1]);
    }
    const bypassModels = new Set<string>();
    for (const [table, tableState] of state) {
      for (const policy of tableState.policies.values()) {
        if ((policy.using ?? '').includes('bypass_rls') || (policy.withCheck ?? '').includes('bypass_rls')) {
          bypassModels.add(tableToModel.get(table) ?? table);
        }
      }
    }
    const interceptors = readFileSync(
      join(process.cwd(), 'src', 'lib', 'prisma-interceptors.ts'),
      'utf8',
    );
    const allowlistBlock = interceptors.match(/BYPASS_RLS_ALLOWED_MODELS = \[([\s\S]*?)\]/)?.[1] ?? '';
    const allowlist = [...allowlistBlock.matchAll(/'(\w+)'/g)].map((m) => m[1]);
    expect(allowlist.length).toBeGreaterThan(10); // guarda contra parse vazio
    expect(allowlist.filter((model) => !bypassModels.has(model))).toEqual([]);
  });

  // FIX-RLS-TENANT-3-20261215 (Nilo 13): policy de tabela tenant que não referencia
  // app.current_tenant_id não isola nada (ex.: só exige contexto setado, padrão
  // app-context válido apenas para globais como AiEngineSetting/FeatureFlag).
  // Default-deny sem GUC depende dessa referência em toda policy tenant vigente.
  it('toda policy vigente de tabela tenant referencia app.current_tenant_id', () => {
    const dir = join(process.cwd(), 'prisma', 'migrations');
    const sql = readdirSync(dir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort()
      .map((n) => readFileSync(join(dir, n, 'migration.sql'), 'utf8'))
      .join('\n');
    const state = analyzeRlsState(sql);
    const schema = readFileSync(join(process.cwd(), 'prisma', 'schema.prisma'), 'utf8');
    const offenders: string[] = [];
    let checked = 0;
    for (const m of schema.matchAll(/^model\s+(\w+)\s*\{([\s\S]*?)^\}/gm)) {
      if (!/^\s*(organizationId|tenantId)\s+\w+/m.test(m[2])) continue;
      const table = m[2].match(/@@map\("([^"]+)"\)/)?.[1] ?? m[1];
      if (['user', 'session', 'account', 'verification'].includes(table)) continue;
      for (const policy of state.get(table)?.policies.values() ?? []) {
        checked += 1;
        const expr = `${policy.using ?? ''} ${policy.withCheck ?? ''}`;
        if (!expr.includes('current_tenant_id')) offenders.push(`${table}:${policy.name}`);
      }
    }
    expect(checked).toBeGreaterThan(100); // guarda contra parse vazio
    expect(offenders).toEqual([]);
  });
});
