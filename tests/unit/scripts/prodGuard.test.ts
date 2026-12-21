import { describe, expect, it, vi } from 'vitest';
import { assertProductionGuard } from '../../../scripts/lib/prodGuard.js';

describe('assertProductionGuard (B-06)', () => {
  it('recusa NODE_ENV=production sem opt-in', () => {
    expect(() => assertProductionGuard('clean-leads', { NODE_ENV: 'production' })).toThrow(/NODE_ENV=production/);
  });

  it('recusa host gerenciado/produtivo mesmo fora de NODE_ENV=production', () => {
    expect(() =>
      assertProductionGuard('seed', {
        NODE_ENV: 'development',
        DATABASE_URL: 'postgres://u:p@db.abc.supabase.co:5432/postgres',
      }),
    ).toThrow(/host produtivo/);
  });

  it('recusa todos os padrões de host gerenciado/produtivo', () => {
    const hosts = [
      'db.x.rds.amazonaws.com',
      'db.x.supabase.co',
      'aws-0.pooler.supabase.com',
      'ep-x.neon.tech',
      'srv.postgres.database.azure.com',
      'inst.gcp.cloudsql.example.com',
      'prod-db.internal',
      'db.prod.internal',
    ];
    for (const host of hosts) {
      expect(
        () => assertProductionGuard('seed', { DATABASE_URL: `postgres://u:p@${host}/db` }),
        host,
      ).toThrow(/host produtivo/);
    }
  });

  it('não vaza credenciais da URL na mensagem de erro', () => {
    try {
      assertProductionGuard('seed', { DATABASE_URL: 'postgres://user:segredo@x.rds.amazonaws.com/db' });
      throw new Error('deveria ter lançado');
    } catch (e) {
      expect((e as Error).message).not.toContain('segredo');
    }
  });

  it('aceita apenas o opt-in específico do script', () => {
    const env = { NODE_ENV: 'production' };
    expect(() => assertProductionGuard('clean-leads', { ...env, ALLOW_PROD_SEED: 'clean-leads' })).not.toThrow();
    expect(() => assertProductionGuard('clean-leads', { ...env, ALLOW_PROD_SEED: 'seed' })).toThrow();
    expect(() => assertProductionGuard('clean-leads', { ...env, ALLOW_PROD_SEED: '1' })).toThrow();
    expect(() => assertProductionGuard('clean-leads', { ...env, ALLOW_PROD_SEED: 'true' })).toThrow();
  });

  it('recusa URL de banco presente mas inválida (fail-closed, B-06)', () => {
    expect(() => assertProductionGuard('seed', { DATABASE_URL: 'não-é-url' })).toThrow(/inválida/);
    expect(() =>
      assertProductionGuard('seed', { TEST_DATABASE_URL: 'postgres://u:p@db.x.neon.tech/db' }),
    ).toThrow(/host produtivo/);
    expect(() => assertProductionGuard('seed', { NODE_ENV: 'prod' })).toThrow(/NODE_ENV=prod/);
  });

  it('allowlist SEED_ALLOWED_HOSTS recusa host desconhecido (fail-closed opcional)', () => {
    const env = { SEED_ALLOWED_HOSTS: 'localhost, db-test.internal' };
    expect(() =>
      assertProductionGuard('seed', { ...env, DATABASE_URL: 'postgres://u:p@localhost:5432/dev' }),
    ).not.toThrow();
    expect(() =>
      assertProductionGuard('seed', { ...env, DATABASE_URL: 'postgres://u:p@db.empresa.com:5432/prod' }),
    ).toThrow(/allowlist/);
  });

  it('bypass ALLOW_PROD_SEED emite registro de auditoria (nunca silencioso)', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      assertProductionGuard('seed', { NODE_ENV: 'production', ALLOW_PROD_SEED: 'seed' });
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('AUDITORIA'));
    } finally {
      warn.mockRestore();
    }
  });

  it('permite execução em dev/test com banco local', () => {
    expect(() =>
      assertProductionGuard('seed', { NODE_ENV: 'development', DATABASE_URL: 'postgres://u:p@localhost:5432/dev' }),
    ).not.toThrow();
    expect(() => assertProductionGuard('seed', { NODE_ENV: 'test' })).not.toThrow();
    expect(() => assertProductionGuard('seed', {})).not.toThrow();
  });
});
