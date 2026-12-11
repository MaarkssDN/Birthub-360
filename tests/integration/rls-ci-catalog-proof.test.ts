import { Pool } from 'pg';
import { afterAll, describe, expect, it } from 'vitest';

/**
 * DEM-20261211-014 — prova de RLS no CI contra o Postgres efêmero JÁ migrado.
 *
 * Conecta como o papel de aplicação real (prospector_app, sem BYPASSRLS — mesmo DATABASE_URL do
 * resto da suíte de integração) e lê o catálogo do banco (não os arquivos de migration): o que vale
 * é o estado que `prisma migrate deploy` realmente produziu, inclusive SQL dinâmico/blocos DO que o
 * gate estático (scripts/security/check-rls-coverage.ts) não enxerga. Complementa
 * rls-postgres-direct-enforcement.test.ts (bloqueio comportamental A/B em ForecastSnapshot).
 */
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

// Mesmas exceções do gate estático (auth global do better-auth: sem tenant na própria linha).
const AUTH_GLOBAL_TABLES = ['user', 'session', 'account', 'verification'];

afterAll(async () => {
  await pool.end();
});

describe('prova de RLS no banco migrado, como papel sem BYPASSRLS', () => {
  it('o papel da conexão não é superuser nem BYPASSRLS (senão a prova abaixo seria vazia)', async () => {
    const { rows } = await pool.query(
      `SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user`,
    );
    expect(rows[0]).toEqual({ rolsuper: false, rolbypassrls: false });
  });

  it('toda tabela com organizationId/tenantId tem RLS habilitada E forçada', async () => {
    const { rows } = await pool.query<{ table: string; rls: boolean; forced: boolean }>(
      `SELECT c.relname AS "table", c.relrowsecurity AS rls, c.relforcerowsecurity AS forced
         FROM pg_class c
         JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = current_schema()
          AND c.relkind IN ('r', 'p')
          AND EXISTS (
            SELECT 1 FROM pg_attribute a
             WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
               AND a.attname IN ('organizationId', 'tenantId')
          )
          AND lower(c.relname) <> ALL($1::text[])
        ORDER BY 1`,
      [AUTH_GLOBAL_TABLES],
    );
    expect(rows.length).toBeGreaterThan(100); // guarda contra a query casar zero tabelas
    expect(rows.filter((r) => !r.rls || !r.forced).map((r) => r.table)).toEqual([]);
  });

  it('nenhuma policy de tabela tenant-bearing tem USING/WITH CHECK (true)', async () => {
    const { rows } = await pool.query<{ table: string; policy: string; cmd: string }>(
      `SELECT p.tablename AS "table", p.policyname AS policy, p.cmd
         FROM pg_policies p
        WHERE p.schemaname = current_schema()
          AND (regexp_replace(coalesce(p.qual, ''), '[()\\s]', '', 'g') = 'true'
            OR regexp_replace(coalesce(p.with_check, ''), '[()\\s]', '', 'g') = 'true')
          AND EXISTS (
            SELECT 1 FROM pg_attribute a
              JOIN pg_class c ON c.oid = a.attrelid
              JOIN pg_namespace n ON n.oid = c.relnamespace
             WHERE n.nspname = p.schemaname AND c.relname = p.tablename
               AND a.attnum > 0 AND NOT a.attisdropped
               AND a.attname IN ('organizationId', 'tenantId')
          )
        ORDER BY 1, 2`,
    );
    expect(rows).toEqual([]);
  });
});
