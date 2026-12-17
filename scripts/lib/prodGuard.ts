// Guarda de produção para scripts de seed/reset/admin (B-06, Agente 14).
//
// Recusa executar com NODE_ENV=production ou com DATABASE_URL/DIRECT_URL apontando para host
// gerenciado/produtivo, a menos que o operador defina ALLOW_PROD_SEED=<nome-do-script> — um
// opt-in específico por script (um valor genérico como "1" ou o nome de outro script não vale).
//
// Os padrões de host espelham prisma/seed.ts (assertSeedEnvironmentSafe). Não importamos aquele
// módulo porque ele executa o seed como efeito colateral quando process.argv[1] termina em "seed.ts".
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
  const nodeEnv = (env.NODE_ENV ?? '').trim().toLowerCase();
  if (nodeEnv === 'production' || nodeEnv === 'prod') return `NODE_ENV=${nodeEnv}`;
  for (const key of ['DATABASE_URL', 'DIRECT_URL', 'TEST_DATABASE_URL'] as const) {
    const rawUrl = env[key];
    if (!rawUrl) continue;
    let hostname = '';
    try {
      hostname = new URL(rawUrl).hostname.toLowerCase();
    } catch {
      // Fail-closed (B-06): URL presente mas ilegível não pode ser tratada como segura —
      // o script aborta em vez de seguir contra um banco desconhecido.
      return `${key} presente mas inválida/ilegível (host não verificável)`;
    }
    if (FORBIDDEN_PRODUCTION_HOST_PATTERNS.some((pattern) => pattern.test(hostname))) {
      return `${key} aponta para host produtivo/gerenciado`;
    }
    // Allowlist opcional (B-06): com SEED_ALLOWED_HOSTS definido (lista separada por vírgula),
    // qualquer host fora dela é recusado — fecha o buraco do host produtivo desconhecido.
    const allowedHosts = (env.SEED_ALLOWED_HOSTS ?? '')
      .split(',')
      .map((h) => h.trim().toLowerCase())
      .filter(Boolean);
    if (allowedHosts.length > 0 && !allowedHosts.includes(hostname)) {
      return `${key} aponta para host fora da allowlist SEED_ALLOWED_HOSTS`;
    }
  }
  return null;
}

export function assertProductionGuard(scriptName: string, env: Env = process.env): void {
  const reason = productionReason(env);
  if (!reason) return;
  if (env.ALLOW_PROD_SEED === scriptName) {
    // Bypass nunca silencioso (B-06): registro de auditoria em stderr, sem hostname/credencial.
    console.warn(
      `[ProdGuard/B-06] AUDITORIA: ${scriptName} executando com bypass ALLOW_PROD_SEED apesar de: ${reason}.`,
    );
    return;
  }
  throw new Error(
    `[ProdGuard/B-06] ${scriptName} recusado: ${reason}. ` +
      `Para executar de propósito em produção, defina ALLOW_PROD_SEED=${scriptName}.`,
  );
}
