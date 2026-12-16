/**
 * Configuração do pool pg + orçamento de concorrência de workers.
 *
 * Auditoria AUDIT-PERF-RESILIENCIA-20261215: pool de 10 com
 * connectionTimeoutMillis de 30s mascara saturação (request espera em fila
 * em vez de falhar rápido) e as concorrências explícitas dos workers somam
 * muito além do pool, sem orçamento por processo. Este módulo centraliza os
 * tetos com validação/clamp de env (valor inválido não vira NaN no pg) e
 * expõe o orçamento que workers devem respeitar.
 */

export interface DbPoolConfig {
  max: number;
  idleTimeoutMillis: number;
  connectionTimeoutMillis: number;
}

function parseClampedInt(
  raw: string | undefined,
  fallback: number,
  min: number,
  max: number,
): number {
  if (raw === undefined) return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

export function resolveDbPoolConfig(env: NodeJS.ProcessEnv = process.env): DbPoolConfig {
  const isTest = env.NODE_ENV === 'test';
  return {
    // Produção: abaixo do pool_size 15 do pooler Supabase em modo Session.
    max: parseClampedInt(env.DB_POOL_MAX, isTest ? 25 : 10, 1, isTest ? 50 : 14),
    idleTimeoutMillis: parseClampedInt(env.DB_POOL_IDLE_TIMEOUT_MS, 30_000, 5_000, 120_000),
    // Fail-fast: 10s (era 30s fixo) — saturação vira erro tratável, não fila silenciosa.
    connectionTimeoutMillis: parseClampedInt(
      env.DB_POOL_CONNECTION_TIMEOUT_MS,
      10_000,
      1_000,
      30_000,
    ),
  };
}

/**
 * Orçamento de concorrência de um worker dado o pool do processo: reserva
 * conexões para o tráfego HTTP e nunca devolve menos que 1 nem mais que o
 * solicitado. Workers novos devem passar por aqui; os existentes migram
 * gradualmente (ver handoff da missão).
 */
export function workerConcurrencyWithinPoolBudget(
  requested: number,
  poolMax: number = resolveDbPoolConfig().max,
  httpReserve: number = 2,
): number {
  const budget = Math.max(1, poolMax - Math.max(0, httpReserve));
  return Math.max(1, Math.min(requested, budget));
}
