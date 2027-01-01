import { describe, expect, it } from 'vitest';
import {
  assertProductionGuard,
  assertSeedNotProduction,
} from '../../../scripts/lib/prodGuard.js';

describe('assertProductionGuard (B-06)', () => {
  it('recusa NODE_ENV=production sem opt-in', () => {
    expect(() =>
      assertProductionGuard('clean-leads', {
        NODE_ENV: 'production',
        DATABASE_URL: 'postgres://u:p@localhost:5432/dev',
      }),
    ).toThrow(/NODE_ENV=production/);
  });

  it('recusa host gerenciado/produtivo mesmo fora de NODE_ENV=production', () => {
    expect(() =>
      assertProductionGuard('seed', {
        NODE_ENV: 'development',
        DATABASE_URL: 'postgres://u:p@db.abc.supabase.co:5432/postgres',
      }),
    ).toThrow(/host produtivo/);
  });

  it('não vaza credenciais da URL na mensagem de erro', () => {
    try {
      assertProductionGuard('seed', { DATABASE_URL: 'postgres://user:segredo@x.rds.amazonaws.com/db' });
      throw new Error('deveria ter lançado');
    } catch (e) {
      expect((e as Error).message).not.toContain('segredo');
    }
  });

  it('aceita apenas o opt-in específico do script, com alvo válido conhecido', () => {
    const env = { NODE_ENV: 'production', DATABASE_URL: 'postgres://u:p@localhost:5432/dev' };
    expect(() => assertProductionGuard('clean-leads', { ...env, ALLOW_PROD_SEED: 'clean-leads' })).not.toThrow();
    expect(() => assertProductionGuard('clean-leads', { ...env, ALLOW_PROD_SEED: 'seed' })).toThrow();
    expect(() => assertProductionGuard('clean-leads', { ...env, ALLOW_PROD_SEED: '1' })).toThrow();
    expect(() => assertProductionGuard('clean-leads', { ...env, ALLOW_PROD_SEED: 'true' })).toThrow();
  });

  it('opt-in não libera dúvida mascarada por NODE_ENV=production ou host produtivo', () => {
    // Casos do parecer REPROVADO do Silas sobre 67fcce18: a classificação de
    // produção não pode mascarar URL inválida/ausente nem scheme errado.
    const optIn = { ALLOW_PROD_SEED: 'clean-leads' };
    expect(() =>
      assertProductionGuard('clean-leads', { NODE_ENV: 'production', ...optIn }),
    ).toThrow(/alvo desconhecido/);
    expect(() =>
      assertProductionGuard('clean-leads', {
        NODE_ENV: 'production',
        DATABASE_URL: 'não-é-url',
        ...optIn,
      }),
    ).toThrow(/inválida/);
    expect(() =>
      assertProductionGuard('clean-leads', {
        DATABASE_URL: 'postgres://u:p@db.exemplo.supabase.co:5432/postgres',
        DIRECT_URL: 'não-é-url',
        ...optIn,
      }),
    ).toThrow(/inválida/);
    expect(() =>
      assertProductionGuard('clean-leads', {
        DATABASE_URL: 'http://localhost:5432/dev',
        ...optIn,
      }),
    ).toThrow(/inválida/);
  });

  it('exige DATABASE_URL Postgres efetiva: TEST/DIRECT sozinhas não satisfazem', () => {
    const local = 'postgres://u:p@localhost:5432/dev';
    expect(() =>
      assertProductionGuard('seed', { NODE_ENV: 'test', TEST_DATABASE_URL: local }),
    ).toThrow(/alvo desconhecido/);
    expect(() => assertProductionGuard('seed', { DIRECT_URL: local })).toThrow(
      /alvo desconhecido/,
    );
    expect(() =>
      assertProductionGuard('seed', {
        NODE_ENV: 'production',
        TEST_DATABASE_URL: local,
        ALLOW_PROD_SEED: 'seed',
      }),
    ).toThrow(/alvo desconhecido/);
  });

  it('recusa URL de banco presente mas inválida (fail-closed, B-06)', () => {
    expect(() => assertProductionGuard('seed', { DATABASE_URL: 'não-é-url' })).toThrow(/inválida/);
    expect(() =>
      assertProductionGuard('seed', {
        DATABASE_URL: 'postgres://u:p@localhost:5432/dev',
        TEST_DATABASE_URL: 'postgres://u:p@db.x.neon.tech/db',
      }),
    ).toThrow(/host produtivo/);
    expect(() =>
      assertProductionGuard('seed', {
        NODE_ENV: 'prod',
        DATABASE_URL: 'postgres://u:p@localhost:5432/dev',
      }),
    ).toThrow(/NODE_ENV=prod/);
  });

  it('permite execução em dev/test com banco local comprovado', () => {
    const local = 'postgres://u:p@localhost:5432/dev';
    expect(() =>
      assertProductionGuard('seed', { NODE_ENV: 'development', DATABASE_URL: local }),
    ).not.toThrow();
    expect(() =>
      assertProductionGuard('seed', {
        NODE_ENV: 'test',
        DATABASE_URL: local,
        TEST_DATABASE_URL: local,
      }),
    ).not.toThrow();
  });

  it('bloqueia alvo desconhecido, mesmo com opt-in (fail-closed)', () => {
    // Sem nenhuma URL não há como comprovar que o alvo não é produção.
    expect(() => assertProductionGuard('seed', { NODE_ENV: 'test' })).toThrow(
      /alvo desconhecido/,
    );
    expect(() => assertProductionGuard('seed', {})).toThrow(/alvo desconhecido/);
    expect(() =>
      assertProductionGuard('seed', { NODE_ENV: 'development', ALLOW_PROD_SEED: 'seed' }),
    ).toThrow(/alvo desconhecido/);
    expect(() =>
      assertProductionGuard('seed', { DATABASE_URL: 'não-é-url', ALLOW_PROD_SEED: 'seed' }),
    ).toThrow(/inválida/);
  });
});

describe('assertSeedNotProduction (B-06, demo sem bypass)', () => {
  const local = 'postgres://u:p@localhost:5432/dev';

  it('permite alvo local comprovado fora de produção', () => {
    expect(() =>
      assertSeedNotProduction('create-demo', { NODE_ENV: 'development', DATABASE_URL: local }),
    ).not.toThrow();
  });

  it('bloqueia produção mesmo com ALLOW_PROD_SEED específico ou genérico', () => {
    expect(() =>
      assertSeedNotProduction('create-demo', {
        NODE_ENV: 'production',
        DATABASE_URL: local,
        ALLOW_PROD_SEED: 'create-demo',
      }),
    ).toThrow(/não há bypass/);
    expect(() =>
      assertSeedNotProduction('create-demo', {
        NODE_ENV: 'development',
        DATABASE_URL: 'postgres://u:p@db.exemplo.neon.tech/db',
        ALLOW_PROD_SEED: 'true',
      }),
    ).toThrow(/host produtivo/);
  });

  it('bloqueia dúvida: NODE_ENV=prod, URL inválida e alvo desconhecido', () => {
    expect(() =>
      assertSeedNotProduction('seed-team', { NODE_ENV: 'prod', DATABASE_URL: local }),
    ).toThrow(/NODE_ENV=prod/);
    expect(() =>
      assertSeedNotProduction('seed-team', { DATABASE_URL: 'não-é-url' }),
    ).toThrow(/inválida/);
    expect(() => assertSeedNotProduction('seed-team', { NODE_ENV: 'development' })).toThrow(
      /alvo desconhecido/,
    );
  });
});
