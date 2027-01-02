import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * FIX-RLS-TENANT-3-20261215 (Nilo 13) — default-deny sem contexto + vazamento de GUC no pool.
 *
 * O caminho sem contexto de `executeWithRls` (src/lib/prisma.ts) roda no client base sem
 * setar GUC nenhum: a segurança desse caminho depende de (a) toda policy tenant referenciar
 * `app.current_tenant_id` (sem GUC = sem match = default-deny) e (b) o `set_config(..., TRUE)`
 * transacional não vazar para a próxima query que reutilizar a mesma conexão do pool.
 * Este teste prova (a) e (b) no banco, com conexão pg crua e papel sem BYPASSRLS
 * (mesmo padrão de rls-postgres-direct-enforcement.test.ts), usando ForecastSnapshot
 * (model fora de TENANT_INJECTED_MODELS — o bloqueio só pode vir do Postgres).
 */

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

const ORG_A = 'test-rls-deny-org-a';
const ORG_B = 'test-rls-deny-org-b';
const SNAPSHOT_ID = 'test-rls-deny-snapshot';

async function withTenant<T>(
  tenantId: string | null,
  fn: (client: import('pg').PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`SELECT set_config('app.bypass_rls', 'off', TRUE)`);
    if (tenantId !== null) {
      await client.query(`SELECT set_config('app.current_tenant_id', $1, TRUE)`, [tenantId]);
    }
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

describe('RLS default-deny sem contexto e sem vazamento de GUC entre transações', () => {
  beforeAll(async () => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SELECT set_config('app.bypass_rls', 'on', TRUE)`);
      for (const [id, name] of [
        [ORG_A, 'RLS Deny Org A'],
        [ORG_B, 'RLS Deny Org B'],
      ] as const) {
        await client.query(
          `INSERT INTO "Organization" (id, name, "updatedAt") VALUES ($1, $2, now())
           ON CONFLICT (id) DO NOTHING`,
          [id, name],
        );
      }
      await client.query(
        `INSERT INTO "ForecastSnapshot"
           (id, "organizationId", period, "rulesVersion", "commitAmount", "bestCaseAmount", "forecastAmount")
         VALUES ($1, $2, '2026-09', '1.0', 100, 200, 150)
         ON CONFLICT (id) DO NOTHING`,
        [SNAPSHOT_ID, ORG_A],
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  });

  afterAll(async () => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SELECT set_config('app.bypass_rls', 'on', TRUE)`);
      await client.query(`DELETE FROM "ForecastSnapshot" WHERE id = $1`, [SNAPSHOT_ID]);
      await client.query('COMMIT');
    } catch {
      await client.query('ROLLBACK').catch(() => {});
    } finally {
      client.release();
      await pool.end();
    }
  });

  it('tenant dono enxerga a própria linha (controle positivo)', async () => {
    const { rows } = await withTenant(ORG_A, (client) =>
      client.query(`SELECT id FROM "ForecastSnapshot" WHERE id = $1`, [SNAPSHOT_ID]),
    );
    expect(rows).toHaveLength(1);
  });

  it('outro tenant não enxerga a linha', async () => {
    const { rows } = await withTenant(ORG_B, (client) =>
      client.query(`SELECT id FROM "ForecastSnapshot" WHERE id = $1`, [SNAPSHOT_ID]),
    );
    expect(rows).toHaveLength(0);
  });

  it('sem app.current_tenant_id (default-deny) não enxerga linha nenhuma', async () => {
    const { rows } = await withTenant(null, (client) =>
      client.query(`SELECT id FROM "ForecastSnapshot" WHERE id = $1`, [SNAPSHOT_ID]),
    );
    expect(rows).toHaveLength(0);
  });

  it('INSERT sem contexto falha com 42501', async () => {
    let caught: (Error & { code?: string }) | undefined;
    try {
      await withTenant(null, (client) =>
        client.query(
          `INSERT INTO "ForecastSnapshot"
             (id, "organizationId", period, "rulesVersion", "commitAmount", "bestCaseAmount", "forecastAmount")
           VALUES ('test-rls-deny-hack', $1, '2026-09', '1.0', 1, 1, 1)`,
          [ORG_A],
        ),
      );
    } catch (error) {
      caught = error as Error & { code?: string };
    }
    expect(caught?.code).toBe('42501');
  });

  it('GUC transacional não vaza para a próxima transação na mesma conexão', async () => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SELECT set_config('app.bypass_rls', 'off', TRUE)`);
      await client.query(`SELECT set_config('app.current_tenant_id', $1, TRUE)`, [ORG_A]);
      const inside = await client.query(`SELECT id FROM "ForecastSnapshot" WHERE id = $1`, [
        SNAPSHOT_ID,
      ]);
      expect(inside.rows).toHaveLength(1);
      await client.query('COMMIT');

      // Mesma conexão física, nova transação, sem setar tenant: se o GUC tivesse vazado
      // (set_config de sessão), a linha de ORG_A continuaria visível aqui.
      await client.query('BEGIN');
      await client.query(`SELECT set_config('app.bypass_rls', 'off', TRUE)`);
      const after = await client.query(`SELECT id FROM "ForecastSnapshot" WHERE id = $1`, [
        SNAPSHOT_ID,
      ]);
      expect(after.rows).toHaveLength(0);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  });
});
