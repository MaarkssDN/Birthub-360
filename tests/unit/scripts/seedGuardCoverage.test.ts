import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// B-06: todo script que semeia/importa/cria demo precisa chamar a guarda de produção.
// Sem este teste, um script novo sem guarda passa verde (foi o caso de
// seed-capability-engine.ts e import-agent-catalog.ts na AUDIT-SEEDS-20261215).
const GUARDED_SCRIPTS = [
  'scripts/seed-team.ts',
  'scripts/seed-video-demo.ts',
  'scripts/seed-multi-cargo.ts',
  'scripts/seed-capability-engine.ts',
  'scripts/import-agent-catalog.ts',
  'scripts/create-demo.ts',
  'scripts/clean-leads.ts',
  'scripts/emergency-reset-all-passwords.ts',
  'seed_users.ts',
  'create-auth.ts',
  'create_admin_user.ts',
  'recreate-account.ts',
  'scripts/create-user-marcelin.ts',
  'scripts/create-user-marcelin-all-roles.ts',
  'scripts/create-temp-audit-user.ts',
  'scripts/delete-temp-audit-user.ts',
  'scripts/update-user-role.ts',
];

describe('cobertura da guarda de produção em seeds (B-06)', () => {
  it.each(GUARDED_SCRIPTS)('%s chama assertProductionGuard', (relPath) => {
    const source = readFileSync(join(process.cwd(), relPath), 'utf8');
    expect(source).toMatch(/assertProductionGuard\('/);
  });

  it('seed-multi-cargo chama a guarda dentro da função exportada', () => {
    const source = readFileSync(join(process.cwd(), 'scripts/seed-multi-cargo.ts'), 'utf8');
    const exportedFn = source.slice(source.indexOf('export async function runMultiCargoSeed'));
    expect(exportedFn).toMatch(/assertProductionGuard\('seed-multi-cargo'\)/);
  });

  it('seed_users usa papéis canônicos e só imprime credenciais com opt-in', () => {
    const source = readFileSync(join(process.cwd(), 'seed_users.ts'), 'utf8');
    expect(source).not.toMatch(/role: '(CLOSER|SDR)'/);
    expect(source).toContain("SEED_PRINT_CREDENTIALS !== 'true'");
  });

  it('clean-leads exige opt-in explícito e roda em transação', () => {
    const source = readFileSync(join(process.cwd(), 'scripts/clean-leads.ts'), 'utf8');
    expect(source).toContain("CLEAN_LEADS_CONFIRM !== 'delete-all'");
    expect(source).toContain('$transaction');
  });

  it('seed_users roda cada usuário em transação (BEGIN/COMMIT/ROLLBACK)', () => {
    const source = readFileSync(join(process.cwd(), 'seed_users.ts'), 'utf8');
    expect(source).toContain("client.query('BEGIN')");
    expect(source).toContain("client.query('COMMIT')");
    expect(source).toContain("client.query('ROLLBACK')");
  });

  it('create-temp-audit-user não tem senha hardcoded nem imprime credencial', () => {
    const source = readFileSync(
      join(process.cwd(), 'scripts/create-temp-audit-user.ts'),
      'utf8',
    );
    expect(source).not.toMatch(/const password = '/);
    expect(source).not.toContain('PASSWORD: ${password}');
  });

  it('create-auth exige opt-in explícito antes de apagar/recriar admin', () => {
    const source = readFileSync(join(process.cwd(), 'create-auth.ts'), 'utf8');
    expect(source).toContain("CREATE_AUTH_CONFIRM !== 'recreate-admin'");
  });

  it('seed-team só apaga demais usuários com opt-in explícito', () => {
    const source = readFileSync(join(process.cwd(), 'scripts/seed-team.ts'), 'utf8');
    expect(source).toContain("SEED_TEAM_DELETE_OTHER_USERS === 'true'");
  });

  it('seed-video-demo só apaga registros marcados como demonstração/sintéticos', () => {
    const source = readFileSync(join(process.cwd(), 'scripts/seed-video-demo.ts'), 'utf8');
    expect(source).not.toMatch(/deleteMany\(\{\s*where:\s*\{\s*organizationId:\s*org\.id\s*\}\s*\}\)/);
    expect(source).toContain("[DEMO-SYNTHETIC]");
  });
});
