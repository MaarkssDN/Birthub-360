// Item 9 §9 (R8/B-06): prova a recusa do guard sem tocar banco nem rodar script destrutivo.
import { describe, it, expect } from 'vitest';
import { assertScriptNotProduction } from '../../../scripts/lib/production-guard.js';

describe('assertScriptNotProduction', () => {
  it('recusa NODE_ENV=production com mensagem clara e nome do script', () => {
    expect(() =>
      assertScriptNotProduction('scripts/clean-leads.ts', { NODE_ENV: 'production' }),
    ).toThrow(/clean-leads\.ts.*NODE_ENV=production/);
  });

  it('recusa NODE_ENV com espaços/caixa alta', () => {
    expect(() =>
      assertScriptNotProduction('scripts/seed.ts', { NODE_ENV: ' Production ' }),
    ).toThrow(/ProductionGuard\/B-06/);
  });

  it('recusa host gerenciado em DATABASE_URL mesmo sem NODE_ENV', () => {
    expect(() =>
      assertScriptNotProduction('recreate-account.ts', {
        DATABASE_URL: 'postgresql://user:secret@db.example.rds.amazonaws.com:5432/app',
      }),
    ).toThrow(/host produtivo\/gerenciado/);
  });

  it('não vaza credencial da URL na mensagem de recusa', () => {
    try {
      assertScriptNotProduction('recreate-account.ts', {
        DATABASE_URL: 'postgresql://user:secret@db.example.rds.amazonaws.com:5432/app',
      });
      expect.unreachable('deveria ter recusado');
    } catch (error) {
      expect(String(error)).not.toContain('secret');
    }
  });

  it('aceita development com banco local', () => {
    expect(() =>
      assertScriptNotProduction('scripts/seed-team.ts', {
        NODE_ENV: 'development',
        DATABASE_URL: 'postgresql://user:secret@localhost:5432/app_dev',
      }),
    ).not.toThrow();
  });

  it('aceita ambiente sem NODE_ENV nem DATABASE_URL (script falha depois, por conta própria)', () => {
    expect(() => assertScriptNotProduction('scripts/seed.ts', {})).not.toThrow();
  });
});

import {
  assertAdminBootstrapProduction,
  assertBreakGlassProduction,
  isProductionTarget,
} from '../../../scripts/lib/production-guard.js';

const PROD_ENV = {
  NODE_ENV: 'production',
  DATABASE_URL: 'postgresql://user:secret@db.example.rds.amazonaws.com:5432/app',
};
const PROD_TARGET = 'db.example.rds.amazonaws.com';

describe('assertBreakGlassProduction (camada 2)', () => {
  const base = {
    confirmationFlag: '--confirm-global-password-reset',
    envVars: PROD_ENV,
    requireExecute: true,
  };

  it('produção sem flag one-shot recusa', () => {
    expect(() =>
      assertBreakGlassProduction('scripts/emergency-reset-all-passwords.ts', {
        ...base,
        argv: [`--confirm-target=${PROD_TARGET}`, '--execute'],
      }),
    ).toThrow(/flag one-shot/);
  });

  it('produção com flag mas sem confirmação digitada do alvo recusa', () => {
    expect(() =>
      assertBreakGlassProduction('scripts/emergency-reset-all-passwords.ts', {
        ...base,
        argv: ['--confirm-global-password-reset', '--execute'],
      }),
    ).toThrow(/--confirm-target=/);
  });

  it('produção com alvo digitado errado recusa (controle negativo)', () => {
    expect(() =>
      assertBreakGlassProduction('scripts/emergency-reset-all-passwords.ts', {
        ...base,
        argv: [
          '--confirm-global-password-reset',
          '--confirm-target=outro-host',
          '--execute',
        ],
      }),
    ).toThrow(/confirmação digitada/);
  });

  it('produção com flag+alvo e sem --execute é dry-run', () => {
    const result = assertBreakGlassProduction('scripts/emergency-reset-all-passwords.ts', {
      ...base,
      argv: ['--confirm-global-password-reset', `--confirm-target=${PROD_TARGET}`],
    });
    expect(result).toEqual({ isProduction: true, dryRun: true, targetLabel: PROD_TARGET });
  });

  it('produção com flag+alvo+--execute libera escrita', () => {
    const result = assertBreakGlassProduction('scripts/emergency-reset-all-passwords.ts', {
      ...base,
      argv: ['--confirm-global-password-reset', `--confirm-target=${PROD_TARGET}`, '--execute'],
    });
    expect(result.dryRun).toBe(false);
    expect(result.isProduction).toBe(true);
  });

  it('fora de produção não exige flag nem alvo', () => {
    const result = assertBreakGlassProduction('scripts/seed-multi-cargo.ts', {
      confirmationFlag: '--confirm-catalog-seed',
      envVars: { NODE_ENV: 'development', DATABASE_URL: 'postgresql://u:p@localhost:5432/app' },
      argv: [],
    });
    expect(result).toEqual({ isProduction: false, dryRun: false, targetLabel: 'localhost' });
  });

  it('host gerenciado sem NODE_ENV também é produção', () => {
    expect(isProductionTarget({ DATABASE_URL: PROD_ENV.DATABASE_URL })).toBe(true);
    expect(() =>
      assertBreakGlassProduction('scripts/seed-multi-cargo.ts', {
        confirmationFlag: '--confirm-catalog-seed',
        envVars: { DATABASE_URL: PROD_ENV.DATABASE_URL },
        argv: [],
      }),
    ).toThrow(/flag one-shot/);
  });
});

describe('assertAdminBootstrapProduction', () => {
  const base = { confirmationFlag: '--confirm-admin-bootstrap', envVars: PROD_ENV };

  it('produção sem ADMIN existente: alvo digitado basta, sem flag', () => {
    const result = assertAdminBootstrapProduction('scripts/seed-team.ts', {
      ...base,
      existingAdminCount: 0,
      argv: [`--confirm-target=${PROD_TARGET}`],
    });
    expect(result.isProduction).toBe(true);
  });

  it('produção sem ADMIN e sem alvo digitado recusa', () => {
    expect(() =>
      assertAdminBootstrapProduction('scripts/seed-team.ts', {
        ...base,
        existingAdminCount: 0,
        argv: [],
      }),
    ).toThrow(/confirmação digitada/);
  });

  it('produção com ADMIN existente exige flag one-shot', () => {
    expect(() =>
      assertAdminBootstrapProduction('scripts/seed-team.ts', {
        ...base,
        existingAdminCount: 1,
        argv: [`--confirm-target=${PROD_TARGET}`],
      }),
    ).toThrow(/flag one-shot/);
  });

  it('produção com ADMIN, flag e alvo libera', () => {
    const result = assertAdminBootstrapProduction('create_admin_user.ts', {
      ...base,
      existingAdminCount: 2,
      argv: ['--confirm-admin-bootstrap', `--confirm-target=${PROD_TARGET}`],
    });
    expect(result).toEqual({ isProduction: true, dryRun: false, targetLabel: PROD_TARGET });
  });
});
