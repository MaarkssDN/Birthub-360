import { Pool } from 'pg';
import { afterAll, describe, expect, it } from 'vitest';

import {
  GLOBAL_CATALOG_TABLES,
  KNOWN_OPEN_CATALOG_WRITE_FINDINGS,
} from '../../scripts/security/rls-policy-analysis.js';

/**
 * DEM-20261211-006(a) — acesso cruzado nos catálogos globais, como `prospector_app` (sem BYPASSRLS):
 * leitura global continua funcionando; escrita é NEGADA mesmo com `app.current_tenant_id` de um
 * tenant e com `app.bypass_rls = 'on'`. Só é ativo depois que a migration do handoff 13→12 entrar
 * (KNOWN_OPEN_CATALOG_WRITE_FINDINGS vazio) — enquanto houver achado aberto o gate estático
 * (verify:rls-coverage) o sinaliza como AVISO e este teste fica explicitamente pulado.
 */
const migrationApplied = KNOWN_OPEN_CATALOG_WRITE_FINDINGS.length === 0;
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

afterAll(async () => {
  await pool.end();
});

async function asTenant<T>(
  tenantId: string,
  bypass: 'on' | 'off',
  fn: (c: import('pg').PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`SELECT set_config('app.bypass_rls', $1, TRUE), set_config('app.current_tenant_id', $2, TRUE)`, [
      bypass,
      tenantId,
    ]);
    const result = await fn(client);
    await client.query('ROLLBACK'); // nunca persiste nada
    return result;
  } finally {
    client.release();
  }
}

describe.skipIf(!migrationApplied)('catálogos globais: escrita negada ao papel de aplicação (A/B)', () => {
  for (const table of GLOBAL_CATALOG_TABLES) {
    for (const tenant of ['catalog-test-org-a', 'catalog-test-org-b']) {
      for (const bypass of ['off', 'on'] as const) {
        it(`${table}: UPDATE/DELETE de ${tenant} (bypass=${bypass}) afeta 0 linhas e leitura segue global`, async () => {
          await asTenant(tenant, bypass, async (c) => {
            await expect(c.query(`SELECT 1 FROM "${table}" LIMIT 1`)).resolves.toBeDefined();
            const upd = await c.query(`UPDATE "${table}" SET id = id`);
            expect(upd.rowCount).toBe(0);
            const del = await c.query(`DELETE FROM "${table}"`);
            expect(del.rowCount).toBe(0);
          });
        });
      }
    }
    it(`${table}: INSERT por tenant é rejeitado pela policy`, async () => {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query(`SELECT set_config('app.current_tenant_id', 'catalog-test-org-a', TRUE), set_config('app.bypass_rls', 'on', TRUE)`);
        await client.query('SAVEPOINT s');
        // A policy WITH CHECK é avaliada ANTES das constraints NOT NULL no Postgres, então a rejeição por
        // RLS aparece mesmo em tabelas com outras colunas NOT NULL (verificado em PG16 efêmero).
        const result = await client
          .query(`INSERT INTO "${table}" (id) VALUES ('catalog-rls-probe')`)
          .then(() => 'inserted' as const)
          .catch((e: Error) => e.message);
        expect(result, `${table}: INSERT de tenant não pode ser aceito`).not.toBe('inserted');
        if (typeof result === 'string') {
          expect(result).toMatch(/row-level security/i);
        }
      } finally {
        await client.query('ROLLBACK').catch(() => {});
        client.release();
      }
    });
  }
});

describe.runIf(!migrationApplied)('catálogos globais: achado aberto rastreado', () => {
  it('enquanto a migration 13→12 não entra, o teste de escrita negada fica pulado de forma explícita', () => {
    expect(KNOWN_OPEN_CATALOG_WRITE_FINDINGS.length).toBeGreaterThan(0);
  });
});
