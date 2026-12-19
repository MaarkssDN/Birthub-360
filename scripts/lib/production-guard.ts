// Item 9 §9 (R8/B-06): trava de produção compartilhada pelos scripts seed/reset.
// Desenho em camadas aprovado pelo Marcelo em 2026-12-11:
// - Camada 1 (bloqueio absoluto): assertScriptNotProduction — seed demo/destrutivo
//   nunca roda em produção, sem flag de bypass.
// - Camada 2 (break-glass auditável): assertBreakGlassProduction — script cuja
//   finalidade é produção (emergência, bootstrap de admin, catálogo) só roda em
//   produção com flag one-shot explícita + confirmação digitada do alvo
//   (--confirm-target=<hostname>). Opcionalmente dry-run por padrão: sem
//   --execute, o chamador NÃO escreve.
// Espelha assertSeedEnvironmentSafe (prisma/seed.ts) na detecção: NODE_ENV=production
// ou host gerenciado/produtivo em DATABASE_URL/DIRECT_URL. Não imprime URL nem
// credencial (só o hostname, como o padrão existente).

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

type EnvVars = Record<string, string | undefined>;

function databaseHostname(envVars: EnvVars): string | null {
  for (const key of ['DATABASE_URL', 'DIRECT_URL'] as const) {
    const rawUrl = envVars[key];
    if (!rawUrl) continue;
    try {
      return new URL(rawUrl).hostname.toLowerCase();
    } catch {
      // URL inválida: tenta a próxima chave; sem hostname, não é alvo detectado.
    }
  }
  return null;
}

/** Alvo é produção? NODE_ENV=production ou host gerenciado/produtivo na URL do banco. */
export function isProductionTarget(envVars: EnvVars = process.env): boolean {
  if ((envVars.NODE_ENV ?? '').trim().toLowerCase() === 'production') return true;
  const hostname = databaseHostname(envVars);
  return (
    hostname !== null &&
    FORBIDDEN_PRODUCTION_HOST_PATTERNS.some((pattern) => pattern.test(hostname))
  );
}

/**
 * Rótulo do alvo que o operador precisa digitar em --confirm-target=<rótulo>:
 * o hostname do banco (sem credencial). Sem URL parseável, 'production'.
 */
export function productionTargetLabel(envVars: EnvVars = process.env): string {
  return databaseHostname(envVars) ?? 'production';
}

/** Camada 1: bloqueio absoluto em produção, sem bypass. */
export function assertScriptNotProduction(
  scriptName: string,
  envVars: EnvVars = process.env,
): void {
  if (!isProductionTarget(envVars)) return;
  const nodeEnv = (envVars.NODE_ENV ?? '').trim().toLowerCase();
  if (nodeEnv === 'production') {
    throw new Error(
      `[ProductionGuard/B-06] Execução abortada: ${scriptName} não pode ser executado com NODE_ENV=production.`,
    );
  }
  throw new Error(
    `[ProductionGuard/B-06] Execução abortada: ${scriptName} não pode ser executado contra host produtivo/gerenciado ("${productionTargetLabel(envVars)}").`,
  );
}

export interface BreakGlassResult {
  /** Alvo detectado como produção. */
  isProduction: boolean;
  /**
   * true quando requireExecute=true, alvo é produção e --execute NÃO foi passado:
   * o chamador deve apenas relatar o que faria, sem nenhuma escrita.
   */
  dryRun: boolean;
  /** Rótulo do alvo confirmado (hostname), para trilha de auditoria sem credencial. */
  targetLabel: string;
}

export interface BreakGlassOptions {
  /** Flag one-shot obrigatória em produção, ex.: '--confirm-global-password-reset'. */
  confirmationFlag: string;
  argv?: string[];
  envVars?: EnvVars;
  /** Se true, em produção a escrita exige também --execute (dry-run é o padrão). */
  requireExecute?: boolean;
}

/**
 * Camada 2: break-glass. Fora de produção, não exige nada (comportamento atual do
 * script preservado). Em produção exige, cumulativamente:
 * 1. a flag one-shot do script;
 * 2. --confirm-target=<hostname do banco> digitado exatamente;
 * 3. se requireExecute, --execute para escrever (sem ele, dryRun=true).
 */
export function assertBreakGlassProduction(
  scriptName: string,
  options: BreakGlassOptions,
): BreakGlassResult {
  const envVars = options.envVars ?? process.env;
  const argv = options.argv ?? process.argv.slice(2);
  const targetLabel = productionTargetLabel(envVars);

  if (!isProductionTarget(envVars)) {
    return { isProduction: false, dryRun: false, targetLabel };
  }

  if (!argv.includes(options.confirmationFlag)) {
    throw new Error(
      `[ProductionGuard/B-06] Execução abortada: ${scriptName} em produção exige a flag one-shot ${options.confirmationFlag}.`,
    );
  }

  const typedTarget = argv
    .find((arg) => arg.startsWith('--confirm-target='))
    ?.slice('--confirm-target='.length)
    .trim()
    .toLowerCase();
  if (typedTarget !== targetLabel) {
    throw new Error(
      `[ProductionGuard/B-06] Execução abortada: ${scriptName} em produção exige confirmação digitada do alvo: --confirm-target=${targetLabel}.`,
    );
  }

  const dryRun = options.requireExecute === true && !argv.includes('--execute');
  return { isProduction: true, dryRun, targetLabel };
}

/**
 * Bootstrap de admin em produção: permitido sem a flag one-shot somente quando
 * ainda não existe nenhum ADMIN (primeiro acesso); existindo ADMIN, a flag é
 * obrigatória. A confirmação digitada do alvo é exigida nos dois casos — ela é a
 * trava anti-acidente, a flag é a trava anti-repetição.
 */
export function assertAdminBootstrapProduction(
  scriptName: string,
  options: BreakGlassOptions & { existingAdminCount: number },
): BreakGlassResult {
  const envVars = options.envVars ?? process.env;
  const argv = options.argv ?? process.argv.slice(2);
  if (
    isProductionTarget(envVars) &&
    options.existingAdminCount === 0 &&
    !argv.includes(options.confirmationFlag)
  ) {
    // Primeiro ADMIN: dispensa a flag, mantém a confirmação digitada do alvo.
    return assertBreakGlassProduction(scriptName, {
      ...options,
      argv: [...argv, options.confirmationFlag],
    });
  }
  return assertBreakGlassProduction(scriptName, options);
}
