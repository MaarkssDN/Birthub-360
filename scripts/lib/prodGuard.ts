// Guarda canônica única de produção para scripts de seed/demo/catálogo/emergência
// (B-06, Agente 14). Não criar uma segunda guarda: toda política nova entra aqui.
//
// Detecção compartilhada, fail-closed — em caso de dúvida, bloqueia:
// - NODE_ENV=production ou prod;
// - DATABASE_URL/DIRECT_URL/TEST_DATABASE_URL apontando para host
//   gerenciado/produtivo;
// - qualquer URL presente inválida, sem hostname ou fora do scheme
//   postgres/postgresql (alvo não verificável) — validada ANTES da
//   classificação de produção, para NODE_ENV/host produtivo nunca
//   mascararem uma URL ilegível;
// - DATABASE_URL ausente (alvo efetivo desconhecido): DIRECT_URL ou
//   TEST_DATABASE_URL sozinhas não comprovam onde o script vai escrever,
//   pois os consumidores conectam por DATABASE_URL.
// A mensagem de erro nunca vaza credencial — só o hostname, quando houver.
//
// Duas políticas sobre a mesma detecção:
// - assertSeedNotProduction: seed/demo, bloqueio absoluto, sem bypass.
//   Nem ALLOW_PROD_SEED nem flag de linha de comando liberam.
// - assertProductionGuard: catálogo canônico/emergência, que podem ter uso
//   legítimo em produção. Só libera alvo comprovadamente produtivo com
//   opt-in específico ALLOW_PROD_SEED=<nome-do-script> (valor genérico como
//   "1"/"true" ou o nome de outro script não vale). URL inválida ou alvo
//   desconhecido NÃO são liberáveis nem com opt-in: opt-in autoriza um alvo
//   conhecido, não uma dúvida.
//
// Bootstrap de administrador em produção não é exceção desta guarda; se for
// necessário, é proposta separada (modelo break-glass), fora do delta de seeds.
const FORBIDDEN_PRODUCTION_HOST_PATTERNS = [
  /\.rds\.amazonaws\.com$/i,
  /\.supabase\.co$/i,
  /\.pooler\.supabase\.com$/i,
  /\.neon\.tech$/i,
  /\.postgres\.database\.azure\.com$/i,
  /\.gcp\.cloudsql/i,
  /^prod[-.]/i,
  /\.prod\./i,
];

type Env = Record<string, string | undefined>;

export type GuardPolicy = 'demo-absolute' | 'opt-in';

export interface SeedGuardPolicyEntry {
  /** Caminho do script no repositório. */
  path: string;
  policy: GuardPolicy;
}

/**
 * Registro de políticas por script (chave = nome passado à guarda).
 * Script novo de seed/demo/catálogo/emergência precisa entrar aqui e chamar
 * a guarda correspondente — o teste de cobertura quebra se faltar um dos dois.
 */
export const SEED_GUARD_POLICIES: Record<string, SeedGuardPolicyEntry> = {
  'prisma-seed': { path: 'prisma/seed.ts', policy: 'demo-absolute' },
  'create-demo': { path: 'scripts/create-demo.ts', policy: 'demo-absolute' },
  'seed-video-demo': { path: 'scripts/seed-video-demo.ts', policy: 'demo-absolute' },
  'seed-users': { path: 'seed_users.ts', policy: 'demo-absolute' },
  'seed-team': { path: 'scripts/seed-team.ts', policy: 'demo-absolute' },
  'import-agent-catalog': { path: 'scripts/import-agent-catalog.ts', policy: 'opt-in' },
  'seed-capability-engine': { path: 'scripts/seed-capability-engine.ts', policy: 'opt-in' },
  'seed-multi-cargo': { path: 'scripts/seed-multi-cargo.ts', policy: 'opt-in' },
  'clean-leads': { path: 'scripts/clean-leads.ts', policy: 'opt-in' },
  'emergency-reset-all-passwords': {
    path: 'scripts/emergency-reset-all-passwords.ts',
    policy: 'opt-in',
  },
  create_admin_user: { path: 'create_admin_user.ts', policy: 'opt-in' },
  'recreate-account': { path: 'recreate-account.ts', policy: 'opt-in' },
};

type BlockReason =
  | { kind: 'production'; message: string }
  | { kind: 'unverifiable'; message: string };

function blockReason(env: Env): BlockReason | null {
  // 1) Valida TODAS as URLs presentes antes de qualquer classificação.
  //    URL inválida/sem hostname/scheme não-Postgres é dúvida não liberável,
  //    mesmo com NODE_ENV=production, host produtivo em outra URL ou opt-in.
  const hostnames = new Map<string, string>();
  for (const key of ['DATABASE_URL', 'DIRECT_URL', 'TEST_DATABASE_URL'] as const) {
    const rawUrl = env[key]?.trim();
    if (!rawUrl) continue;
    let parsed: URL | null = null;
    try {
      parsed = new URL(rawUrl);
    } catch {
      parsed = null;
    }
    const hostname = parsed?.hostname.toLowerCase() ?? '';
    if (!parsed || !hostname || !['postgres:', 'postgresql:'].includes(parsed.protocol)) {
      return {
        kind: 'unverifiable',
        message: `${key} presente mas inválida/ilegível (host não verificável)`,
      };
    }
    hostnames.set(key, hostname);
  }

  // 2) O alvo efetivo é DATABASE_URL (é por ela que os consumidores
  //    conectam). Sem ela, o alvo é desconhecido — DIRECT_URL ou
  //    TEST_DATABASE_URL sozinhas não satisfazem a guarda.
  if (!hostnames.has('DATABASE_URL')) {
    return {
      kind: 'unverifiable',
      message:
        'DATABASE_URL ausente — alvo desconhecido (sem saber onde vai escrever, não escreve)',
    };
  }

  // 3) Só com alvo válido e conhecido classifica produção.
  const nodeEnv = (env.NODE_ENV ?? '').trim().toLowerCase();
  if (nodeEnv === 'production' || nodeEnv === 'prod') {
    return { kind: 'production', message: `NODE_ENV=${nodeEnv}` };
  }
  for (const [key, hostname] of hostnames) {
    if (FORBIDDEN_PRODUCTION_HOST_PATTERNS.some((pattern) => pattern.test(hostname))) {
      return {
        kind: 'production',
        message: `${key} aponta para host produtivo/gerenciado ("${hostname}")`,
      };
    }
  }
  return null;
}

/** Seed/demo: bloqueio absoluto em produção ou em caso de dúvida, sem bypass. */
export function assertSeedNotProduction(scriptName: string, env: Env = process.env): void {
  const reason = blockReason(env);
  if (!reason) return;
  throw new Error(
    `[ProdGuard/B-06] ${scriptName} recusado: ${reason.message}. ` +
      'Seed/demo nunca executa em produção nem contra alvo não verificável; não há bypass.',
  );
}

/**
 * Catálogo canônico/emergência: alvo produtivo comprovado só com opt-in
 * específico ALLOW_PROD_SEED=<nome-do-script>. Dúvida (URL inválida ou alvo
 * desconhecido) bloqueia sempre, mesmo com opt-in.
 */
export function assertProductionGuard(scriptName: string, env: Env = process.env): void {
  const reason = blockReason(env);
  if (!reason) return;
  if (reason.kind === 'production' && env.ALLOW_PROD_SEED === scriptName) return;
  throw new Error(
    `[ProdGuard/B-06] ${scriptName} recusado: ${reason.message}. ` +
      (reason.kind === 'production'
        ? `Para executar de propósito em produção, defina ALLOW_PROD_SEED=${scriptName}.`
        : 'Corrija a URL do banco; opt-in não libera alvo não verificável.'),
  );
}
