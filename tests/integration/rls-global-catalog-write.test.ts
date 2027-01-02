import { Pool } from 'pg';
import { afterAll, describe, expect, it } from 'vitest';

/**
 * FIX-RLS-TENANT-2-20261215 (Nilo 13) — escrita em catálogos globais.
 *
 * Antes da migration 20261215193500_fix_rls_global_catalog_write, Plan/Integration e os
 * catálogos de agentes/capabilities tinham policy FOR ALL USING (true) WITH CHECK (true):
 * qualquer sessão de tenant podia alterar preços/catálogo de todos os tenants via SQL
 * direto (ou qualquer caminho que alcançasse essas tabelas sem filtro de aplicação).
 *
 * Este teste prova a barreira no banco (conexão pg crua, papel de aplicação sem
 * BYPASSRLS, mesmo padrão de rls-postgres-direct-enforcement.test.ts):
 * - sob contexto de tenant (bypass OFF): SELECT em catálogo funciona, INSERT falha 42501;
 * - sob bypass explícito (seed/admin): INSERT funciona (e é removido no cleanup).
 */

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

const TENANT = 'test-rls-catalog-org';
const PLAN_ID = 'test-rls-catalog-plan';
const INTEGRATION_ID = 'test-rls-catalog-integration';

async function withContext<T>(
  opts: { tenantId: string; bypass: boolean },
  fn: (client: import('pg').PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`SELECT set_config('app.bypass_rls', $1, TRUE)`, [
      opts.bypass ? 'on' : 'off',
    ]);
    await client.query(`SELECT set_config('app.current_tenant_id', $1, TRUE)`, [opts.tenantId]);
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

const INSERT_PLAN_SQL = `
  INSERT INTO "Plan"
    (id, slug, name, "priceCents", currency, "billingInterval", active, "createdAt", "updatedAt")
  VALUES ($1, $2, 'RLS Catalog Test', 100, 'BRL', 'monthly', true, now(), now())
  RETURNING id
`;

const INSERT_INTEGRATION_SQL = `
  INSERT INTO "Integration" (id, provider, config, "createdAt", "updatedAt")
  VALUES ($1, 'rls-catalog-test', '{}'::jsonb, now(), now())
  RETURNING id
`;

describe('catálogos globais — escrita só sob bypass explícito (RLS)', () => {
  afterAll(async () => {
    await withContext({ tenantId: '', bypass: true }, async (client) => {
      await client.query(`DELETE FROM "Plan" WHERE id = $1`, [PLAN_ID]);
      await client.query(`DELETE FROM "Integration" WHERE id = $1`, [INTEGRATION_ID]);
    }).catch(() => {});
    await pool.end();
  });

  it('SELECT em catálogo global funciona sob contexto de tenant', async () => {
    const rows = await withContext({ tenantId: TENANT, bypass: false }, async (client) => {
      const { rows } = await client.query(`SELECT id FROM "Plan" LIMIT 1`);
      return rows;
    });
    expect(Array.isArray(rows)).toBe(true);
  });

  it('INSERT em "Plan" sob contexto de tenant (bypass OFF) falha com 42501', async () => {
    let caught: (Error & { code?: string }) | undefined;
    try {
      await withContext({ tenantId: TENANT, bypass: false }, (client) =>
        client.query(INSERT_PLAN_SQL, [PLAN_ID, 'rls-catalog-test']),
      );
    } catch (error) {
      caught = error as Error & { code?: string };
    }
    expect(caught?.code).toBe('42501');
  });

  it('INSERT em "Integration" sob contexto de tenant (bypass OFF) falha com 42501', async () => {
    let caught: (Error & { code?: string }) | undefined;
    try {
      await withContext({ tenantId: TENANT, bypass: false }, (client) =>
        client.query(INSERT_INTEGRATION_SQL, [INTEGRATION_ID]),
      );
    } catch (error) {
      caught = error as Error & { code?: string };
    }
    expect(caught?.code).toBe('42501');
  });

  it('INSERT em "Plan" sob bypass explícito (seed/admin) funciona', async () => {
    const { rows } = await withContext({ tenantId: '', bypass: true }, (client) =>
      client.query(INSERT_PLAN_SQL, [PLAN_ID, 'rls-catalog-test']),
    );
    expect(rows[0]?.id).toBe(PLAN_ID);
  });
});
