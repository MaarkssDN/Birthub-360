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

// Schema-alvo explícito. NÃO usar current_schema(): o papel prospector_app tem
// `search_path = pg_catalog, public` (scripts/db/create-app-role.sql), então current_schema() devolve
// 'pg_catalog' e as consultas abaixo casavam zero tabelas/policies (a de policies passava vazia).
// Mesmo schema que o Prisma usa: o parâmetro `schema` da DATABASE_URL, com default 'public'.
const TARGET_SCHEMA =
  new URL(process.env.DATABASE_URL ?? 'postgresql://localhost/db').searchParams.get('schema') ?? 'public';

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
        WHERE n.nspname = $2
          AND c.relkind IN ('r', 'p')
          AND EXISTS (
            SELECT 1 FROM pg_attribute a
             WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
               AND a.attname IN ('organizationId', 'tenantId')
          )
          AND lower(c.relname) <> ALL($1::text[])
        ORDER BY 1`,
      [AUTH_GLOBAL_TABLES, TARGET_SCHEMA],
    );
    expect(rows.length).toBeGreaterThan(100); // guarda contra a query casar zero tabelas
    expect(rows.filter((r) => !r.rls || !r.forced).map((r) => r.table)).toEqual([]);
  });

  it('nenhuma policy de tabela tenant-bearing tem USING/WITH CHECK (true)', async () => {
    const { rows } = await pool.query<{ table: string; policy: string; cmd: string; open: boolean }>(
      `SELECT p.tablename AS "table", p.policyname AS policy, p.cmd,
              (regexp_replace(coalesce(p.qual, ''), '[()\\s]', '', 'g') = 'true'
                OR regexp_replace(coalesce(p.with_check, ''), '[()\\s]', '', 'g') = 'true') AS open
         FROM pg_policies p
        WHERE p.schemaname = $1
          AND EXISTS (
            SELECT 1 FROM pg_attribute a
              JOIN pg_class c ON c.oid = a.attrelid
              JOIN pg_namespace n ON n.oid = c.relnamespace
             WHERE n.nspname = p.schemaname AND c.relname = p.tablename
               AND a.attnum > 0 AND NOT a.attisdropped
               AND a.attname IN ('organizationId', 'tenantId')
          )
        ORDER BY 1, 2`,
      [TARGET_SCHEMA],
    );
    // guarda contra a query casar zero policies (o que faria a asserção seguinte passar vazia)
    expect(rows.length).toBeGreaterThan(100);
    expect(rows.filter((r) => r.open).map(({ table, policy, cmd }) => ({ table, policy, cmd }))).toEqual([]);
  });

  // FIX-RLS-TENANT-2-20261215 (Nilo 13): espelho no banco migrado do gate estático
  // globalTableViolations — tabela SEM organizationId/tenantId não pode ter policy de
  // ESCRITA aberta (cmd <> SELECT com qual = true, ou INSERT com with_check = true).
  // Leitura de catálogo (SELECT true) e padrão app-context (USING exige tenant setado,
  // AiEngineSetting/FeatureFlag) continuam permitidos.
  it('nenhuma tabela global tem policy de escrita aberta (true)', async () => {
    const { rows } = await pool.query<{ table: string; policy: string; cmd: string }>(
      `SELECT p.tablename AS "table", p.policyname AS policy, p.cmd
         FROM pg_policies p
        WHERE p.schemaname = $1
          AND p.cmd <> 'SELECT'
          AND (
            regexp_replace(coalesce(p.qual, ''), '[()\\s]', '', 'g') = 'true'
            OR (p.cmd = 'INSERT'
                AND regexp_replace(coalesce(p.with_check, ''), '[()\\s]', '', 'g') = 'true')
          )
          AND NOT EXISTS (
            SELECT 1 FROM pg_attribute a
              JOIN pg_class c ON c.oid = a.attrelid
              JOIN pg_namespace n ON n.oid = c.relnamespace
             WHERE n.nspname = p.schemaname AND c.relname = p.tablename
               AND a.attnum > 0 AND NOT a.attisdropped
               AND a.attname IN ('organizationId', 'tenantId')
          )
        ORDER BY 1, 2`,
      [TARGET_SCHEMA],
    );
    expect(rows).toEqual([]);
  });
});
