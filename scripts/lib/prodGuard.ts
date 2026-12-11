// Guarda de produção para scripts de seed/reset/admin (B-06, Agente 14).
//
// Recusa executar com NODE_ENV=production ou com DATABASE_URL/DIRECT_URL apontando para host
// gerenciado/produtivo, a menos que o operador defina ALLOW_PROD_SEED=<nome-do-script> — um
// opt-in específico por script (um valor genérico como "1" ou o nome de outro script não vale).
//
// Os padrões de host espelham prisma/seed.ts (assertSeedEnvironmentSafe). Não importamos aquele
// módulo porque ele executa o seed quando process.argv[1] termina em "seed.ts" (caso de scripts/seed.ts).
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

function productionReason(env: Env): string | null {
  if ((env.NODE_ENV ?? '').trim().toLowerCase() === 'production') return 'NODE_ENV=production';
  for (const key of ['DATABASE_URL', 'DIRECT_URL'] as const) {
    const rawUrl = env[key];
    if (!rawUrl) continue;
    let hostname = '';
    try {
      hostname = new URL(rawUrl).hostname.toLowerCase();
    } catch {
      continue;
    }
    if (FORBIDDEN_PRODUCTION_HOST_PATTERNS.some((pattern) => pattern.test(hostname))) {
      return `${key} aponta para host produtivo/gerenciado ("${hostname}")`;
    }
  }
  return null;
}

export function assertProductionGuard(scriptName: string, env: Env = process.env): void {
  const reason = productionReason(env);
  if (!reason) return;
  if (env.ALLOW_PROD_SEED === scriptName) return;
  throw new Error(
    `[ProdGuard/B-06] ${scriptName} recusado: ${reason}. ` +
      `Para executar de propósito em produção, defina ALLOW_PROD_SEED=${scriptName}.`,
  );
}
