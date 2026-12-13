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

describe('ressalva R1 do G4 — override explícito, temporário e logado', () => {
  it('nenhuma variável de ambiente concede bypass na camada 1', () => {
    expect(() =>
      assertScriptNotProduction('seed_users.ts', {
        NODE_ENV: 'production',
        ALLOW_PROD_SEED: 'true',
        ALLOW_DEMO_CREATION: 'true',
      }),
    ).toThrow(/ProductionGuard\/B-06/);
  });

  it('nenhuma variável de ambiente concede bypass na camada 2', () => {
    expect(() =>
      assertBreakGlassProduction('scripts/emergency-reset-all-passwords.ts', {
        confirmationFlag: '--confirm-global-password-reset',
        envVars: { ...PROD_ENV, ALLOW_PROD_SEED: 'true', RESET_PASSWORDS_ALLOW_ALL: '1' },
        argv: ['--execute'],
      }),
    ).toThrow(/flag one-shot/);
  });

  it('override concedido em produção é logado sem credencial', () => {
    const events: unknown[] = [];
    const result = assertBreakGlassProduction('scripts/emergency-reset-all-passwords.ts', {
      confirmationFlag: '--confirm-global-password-reset',
      envVars: { ...PROD_ENV, SCRIPT_ACTOR: 'operador-teste' },
      argv: ['--confirm-global-password-reset', `--confirm-target=${PROD_TARGET}`],
      requireExecute: true,
      onOverride: (event) => events.push(event),
    });
    expect(result.dryRun).toBe(true);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      event: 'production_guard_override',
      script: 'scripts/emergency-reset-all-passwords.ts',
      target: PROD_TARGET,
      confirmationFlag: '--confirm-global-password-reset',
      dryRun: true,
      actor: 'operador-teste',
    });
    expect(JSON.stringify(events[0])).not.toContain('secret');
  });

  it('fora de produção não há override nem log', () => {
    const events: unknown[] = [];
    assertBreakGlassProduction('scripts/seed-capability-engine.ts', {
      confirmationFlag: '--confirm-capability-seed',
      envVars: { NODE_ENV: 'development' },
      argv: [],
      onOverride: (event) => events.push(event),
    });
    expect(events).toHaveLength(0);
  });
});

describe('ressalva R2 do G4 — todos os caminhos de detecção do alvo', () => {
  it('DIRECT_URL produtiva não é mascarada por DATABASE_URL local', () => {
    const envVars = {
      NODE_ENV: 'development',
      DATABASE_URL: 'postgresql://app:secret@localhost:5432/app',
      DIRECT_URL: PROD_ENV.DATABASE_URL,
    };
    expect(isProductionTarget(envVars)).toBe(true);
    expect(() =>
      assertBreakGlassProduction('scripts/emergency-reset-all-passwords.ts', {
        confirmationFlag: '--confirm-global-password-reset',
        envVars,
        argv: ['--confirm-global-password-reset', '--confirm-target=localhost', '--execute'],
      }),
    ).toThrow(new RegExp(`--confirm-target=${PROD_TARGET.replaceAll('.', '\\.')}`));
  });

  it('NODE_ENV=production sem URL exige --confirm-target=production', () => {
    expect(() =>
      assertBreakGlassProduction('scripts/reset-passwords.ts', {
        confirmationFlag: '--confirm-production-password-reset',
        envVars: { NODE_ENV: 'production' },
        argv: ['--confirm-production-password-reset'],
      }),
    ).toThrow(/--confirm-target=production/);
    const result = assertBreakGlassProduction('scripts/reset-passwords.ts', {
      confirmationFlag: '--confirm-production-password-reset',
      envVars: { NODE_ENV: 'production' },
      argv: ['--confirm-production-password-reset', '--confirm-target=production'],
      onOverride: () => {},
    });
    expect(result).toEqual({ isProduction: true, dryRun: false, targetLabel: 'production' });
  });
});
