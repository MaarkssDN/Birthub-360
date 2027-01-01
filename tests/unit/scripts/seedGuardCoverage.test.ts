import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  SEED_GUARD_POLICIES,
  assertProductionGuard,
  assertSeedNotProduction,
} from '../../../scripts/lib/prodGuard.js';

// B-06: cobertura comportamental da guarda canônica. Não basta o script
// mencionar a guarda no texto — a decisão precisa funcionar para cada script
// registrado, incluindo os cinco que divergiam entre prodGuard e o modelo
// production-guard do #839 (seed-team, seed-video-demo, seed-multi-cargo,
// clean-leads, emergency-reset-all-passwords).

const LOCAL = { NODE_ENV: 'development', DATABASE_URL: 'postgres://u:p@localhost:5432/dev' };
const PROD_NODE_ENV = { NODE_ENV: 'production', DATABASE_URL: 'postgres://u:p@localhost:5432/dev' };
const PROD_HOST = {
  NODE_ENV: 'development',
  DATABASE_URL: 'postgres://u:p@db.exemplo.supabase.co:5432/postgres',
};
const INVALID_URL = { NODE_ENV: 'development', DATABASE_URL: 'não-é-url' };
const UNKNOWN_TARGET = { NODE_ENV: 'development' };

function runGuard(scriptName: string, env: Record<string, string | undefined>): void {
  const entry = SEED_GUARD_POLICIES[scriptName];
  if (entry.policy === 'demo-absolute') {
    assertSeedNotProduction(scriptName, env);
  } else {
    assertProductionGuard(scriptName, env);
  }
}

describe('cobertura comportamental da guarda de seeds (B-06)', () => {
  it.each(Object.keys(SEED_GUARD_POLICIES))(
    '%s: bloqueia produção e dúvida, permite alvo local comprovado',
    (scriptName) => {
      expect(() => runGuard(scriptName, LOCAL)).not.toThrow();
      expect(() => runGuard(scriptName, PROD_NODE_ENV)).toThrow(/ProdGuard\/B-06/);
      expect(() => runGuard(scriptName, PROD_HOST)).toThrow(/host produtivo/);
      expect(() => runGuard(scriptName, INVALID_URL)).toThrow(/inválida/);
      expect(() => runGuard(scriptName, UNKNOWN_TARGET)).toThrow(/alvo desconhecido/);
    },
  );

  it.each(
    Object.entries(SEED_GUARD_POLICIES)
      .filter(([, entry]) => entry.policy === 'demo-absolute')
      .map(([scriptName]) => scriptName),
  )('%s (demo): nenhum opt-in libera produção', (scriptName) => {
    expect(() =>
      runGuard(scriptName, { ...PROD_NODE_ENV, ALLOW_PROD_SEED: scriptName }),
    ).toThrow(/não há bypass/);
    expect(() => runGuard(scriptName, { ...PROD_HOST, ALLOW_PROD_SEED: scriptName })).toThrow(
      /não há bypass/,
    );
    expect(() => runGuard(scriptName, { ...PROD_HOST, ALLOW_PROD_SEED: 'true' })).toThrow();
  });

  it.each(
    Object.entries(SEED_GUARD_POLICIES)
      .filter(([, entry]) => entry.policy === 'opt-in')
      .map(([scriptName]) => scriptName),
  )('%s (catálogo/emergência): só opt-in específico libera alvo produtivo conhecido', (scriptName) => {
    expect(() =>
      runGuard(scriptName, { ...PROD_HOST, ALLOW_PROD_SEED: scriptName }),
    ).not.toThrow();
    expect(() => runGuard(scriptName, { ...PROD_HOST, ALLOW_PROD_SEED: 'true' })).toThrow();
    expect(() => runGuard(scriptName, { ...PROD_HOST, ALLOW_PROD_SEED: 'outro-script' })).toThrow();
    // Dúvida não é liberável nem com opt-in correto.
    expect(() =>
      runGuard(scriptName, { ...INVALID_URL, ALLOW_PROD_SEED: scriptName }),
    ).toThrow(/inválida/);
    expect(() =>
      runGuard(scriptName, { ...UNKNOWN_TARGET, ALLOW_PROD_SEED: scriptName }),
    ).toThrow(/alvo desconhecido/);
    // Nem mascarada por NODE_ENV=production/host produtivo (parecer
    // REPROVADO do Silas sobre 67fcce18): validar URLs vem primeiro e o
    // alvo efetivo precisa ser uma DATABASE_URL Postgres válida.
    expect(() =>
      runGuard(scriptName, { NODE_ENV: 'production', ALLOW_PROD_SEED: scriptName }),
    ).toThrow(/alvo desconhecido/);
    expect(() =>
      runGuard(scriptName, {
        NODE_ENV: 'production',
        DATABASE_URL: 'não-é-url',
        ALLOW_PROD_SEED: scriptName,
      }),
    ).toThrow(/inválida/);
    expect(() =>
      runGuard(scriptName, {
        ...PROD_HOST,
        DIRECT_URL: 'não-é-url',
        ALLOW_PROD_SEED: scriptName,
      }),
    ).toThrow(/inválida/);
    expect(() =>
      runGuard(scriptName, {
        NODE_ENV: 'test',
        TEST_DATABASE_URL: 'postgres://u:p@localhost:5432/dev',
        ALLOW_PROD_SEED: scriptName,
      }),
    ).toThrow(/alvo desconhecido/);
    expect(() =>
      runGuard(scriptName, {
        DATABASE_URL: 'http://localhost:5432/dev',
        ALLOW_PROD_SEED: scriptName,
      }),
    ).toThrow(/inválida/);
  });

  it('registro cobre todos os scripts seed/demo/catálogo/emergência do repositório', () => {
    const inScripts = readdirSync(join(process.cwd(), 'scripts'))
      .filter((name) =>
        /^(seed-.+|create-demo|clean-leads|emergency-reset-all-passwords|import-agent-catalog)\.ts$/.test(
          name,
        ),
      )
      .map((name) => `scripts/${name}`);
    const discovered = [
      ...inScripts,
      'prisma/seed.ts',
      'seed_users.ts',
      'create_admin_user.ts',
      'recreate-account.ts',
    ].sort();
    const registered = Object.values(SEED_GUARD_POLICIES)
      .map((entry) => entry.path)
      .sort();
    expect(registered).toEqual(discovered);
  });

  it.each(Object.entries(SEED_GUARD_POLICIES))(
    '%s está ligado à guarda da sua política no arquivo real',
    (scriptName, entry) => {
      const source = readFileSync(join(process.cwd(), entry.path), 'utf8');
      const expectedCall =
        entry.policy === 'demo-absolute'
          ? entry.path === 'prisma/seed.ts'
            ? `assertSeedNotProduction('${scriptName}', envVars)`
            : `assertSeedNotProduction('${scriptName}')`
          : `assertProductionGuard('${scriptName}')`;
      expect(source).toContain(expectedCall);
    },
  );

  it('seed-team não deleta os demais usuários', () => {
    const source = readFileSync(join(process.cwd(), 'scripts/seed-team.ts'), 'utf8');
    expect(source).not.toContain('SEED_TEAM_DELETE_OTHER_USERS');
    expect(source).not.toMatch(/user\.deleteMany/);
  });

  it('seed-video-demo: reset desligado por padrão e escopado a registros demo', () => {
    const source = readFileSync(join(process.cwd(), 'scripts/seed-video-demo.ts'), 'utf8');
    expect(source).toContain("process.env.SEED_VIDEO_DEMO_RESET === 'true'");
    expect(source).not.toMatch(
      /deleteMany\(\{\s*where:\s*\{\s*organizationId:\s*org\.id\s*\}\s*\}\)/,
    );
    expect(source).toContain('[DEMO-SYNTHETIC]');
    expect(source).toContain("source: 'Demonstração'");
    // source sozinho não prova pertencimento ao seed: leads/contatos/
    // atividades do reset precisam estar ligados às empresas sintéticas.
    expect(source).toContain('companyId: { in: syntheticCompanyIds }');
  });
});
