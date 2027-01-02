// C28 / B-10 (13 Nilo) — acesso cruzado A/B: catálogos globais + checkpointer.
// Dados 100% sintéticos. Sem banco de teste -> skip (nunca verde falso, AGENTS §30).
// As asserções de enforcement só rodam com RLS_C28_EXPECT_ENFORCED=1, depois que
// Vera 12 aplicar as migrations (catálogos: PR #1494; checkpointer: handoff onda-c28).
import { describe, expect, it } from 'vitest';

const DB_URL = process.env.TEST_DATABASE_URL;
const ENFORCED = process.env.RLS_C28_EXPECT_ENFORCED === '1';
const TENANT_A = 'tenant-sintetico-a-c28';
const TENANT_B = 'tenant-sintetico-b-c28';

async function withTenant<T>(
  tenantId: string,
  fn: (q: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[]; rowCount: number }>) => Promise<T>,
): Promise<T> {
  const { Client } = await import('pg');
  const client = new Client({ connectionString: DB_URL });
  await client.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantId]);
    await client.query("SELECT set_config('app.bypass_rls', 'off', true)");
    const q = async (sql: string, params: unknown[] = []) => {
      const r = await client.query(sql, params as never[]);
      return { rows: r.rows as unknown[], rowCount: r.rowCount ?? 0 };
    };
    const out = await fn(q);
    await client.query('ROLLBACK');
    return out;
  } finally {
    await client.end();
  }
}

describe.skipIf(!DB_URL || !ENFORCED)('B-10 acesso cruzado (C28)', () => {
  it('tenant não escreve em catálogo global (JobRole)', async () => {
    await expect(
      withTenant(TENANT_A, (q) =>
        q('INSERT INTO "JobRole" (id, name) VALUES ($1, $2)', ['c28-sintetico', 'C28 sintético']),
      ),
    ).rejects.toThrow(/row-level security/i);
  });

  it('tenant B não lê checkpoint do tenant A', async () => {
    const rows = await withTenant(TENANT_B, async (q) => {
      const r = await q('SELECT thread_id FROM checkpoints WHERE thread_id LIKE $1', [`${TENANT_A}:%`]);
      return r.rows;
    });
    expect(rows).toHaveLength(0);
  });

  it('tenant A lê apenas os próprios checkpoints', async () => {
    const rows = (await withTenant(TENANT_A, async (q) => {
      const r = await q('SELECT thread_id FROM checkpoints');
      return r.rows;
    })) as Array<{ thread_id: string }>;
    for (const row of rows) expect(row.thread_id.startsWith(`${TENANT_A}:`)).toBe(true);
  });
});
