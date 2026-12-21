import { readFileSync, readdirSync } from 'node:fs';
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

  // Descoberta automática: script novo que escreve no banco sem guarda falha aqui,
  // mesmo se ninguém lembrar de adicioná-lo à lista acima. Isenções explícitas e
  // justificadas; script operacional de outro dono entra com o motivo, não some.
  const WRITE_PATTERN =
    /\.(create|createMany|update|updateMany|upsert|delete|deleteMany)\s*\(|INSERT INTO|DELETE FROM|UPDATE\s+"|signUpEmail/;
  const EXEMPT: Record<string, string> = {
    'scripts/backfill-lead-owner.ts': 'backfill operacional (dono CRM), não seed/demo',
    'scripts/ingestPlaybook.ts': 'ingestão operacional de playbook (dono conhecimento)',
    'scripts/migrateKnowledge.ts': 'migração operacional de conhecimento',
    'scripts/reset-passwords.core.ts': 'core testado com flag própria, CLI fino',
    'scripts/set-admin.core.ts': 'core testado com flag própria, CLI fino',
    'scripts/testSdrAgent.ts': 'harness manual de agente SDR, sem dado demo persistente',
    'scripts/tmp-verify-user.ts': 'somente leitura (verificação)',
    'scripts/verify-marcelin.ts': 'somente leitura (verificação)',
    'scripts/visual-capture-agent.ts': 'captura visual, sem seed/demo',
  };

  it('nenhum script que escreve no banco fica sem guarda fora das isenções', () => {
    const candidates = [
      ...readdirSync(join(process.cwd(), 'scripts'))
        .filter((f) => f.endsWith('.ts'))
        .map((f) => `scripts/${f}`),
      ...readdirSync(process.cwd()).filter((f) => f.endsWith('.ts')),
    ];
    const unguarded = candidates.filter((relPath) => {
      if (relPath in EXEMPT) return false;
      const source = readFileSync(join(process.cwd(), relPath), 'utf8');
      return WRITE_PATTERN.test(source) && !source.includes('assertProductionGuard(');
    });
    expect(unguarded).toEqual([]);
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

  it('seeds de catálogo falham com referência faltante sob SEED_STRICT_REFS', () => {
    for (const rel of ['scripts/seed-capability-engine.ts', 'scripts/import-agent-catalog.ts']) {
      const source = readFileSync(join(process.cwd(), rel), 'utf8');
      expect(source).toContain("SEED_STRICT_REFS === 'true'");
    }
  });

  it('guardas não expõem hostname do banco nas mensagens de erro', () => {
    for (const rel of ['scripts/lib/prodGuard.ts', 'prisma/seed.ts']) {
      const source = readFileSync(join(process.cwd(), rel), 'utf8');
      expect(source).not.toContain('("${hostname}")');
    }
  });

  it('prisma/seed não tem hash dummy fixo e respeita SEED_ALLOWED_HOSTS', () => {
    const source = readFileSync(join(process.cwd(), 'prisma/seed.ts'), 'utf8');
    expect(source).not.toContain('DummyHash');
    expect(source).toContain('seed-disabled:${randomUUID()}');
    expect(source).toContain('SEED_ALLOWED_HOSTS');
  });

  it('seed-team só redefine senha do admin existente com opt-in explícito', () => {
    const source = readFileSync(join(process.cwd(), 'scripts/seed-team.ts'), 'utf8');
    expect(source).toContain("SEED_TEAM_RESET_ADMIN_PASSWORD === 'true'");
    expect(source).toContain('mustChangePassword: true');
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
