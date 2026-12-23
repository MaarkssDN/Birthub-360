export interface OutboundWebhookBackoffConfig {
  baseDelayMs?: number;
  maxDelayMs?: number;
  randomFn?: () => number;
}

function positiveFinite(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback;
}

/**
 * Calcula atraso de retentativa com Exponential Backoff + Full Jitter para evitar
 * tempestade de requisições (thundering herd) quando o endpoint do cliente volta do ar.
 *
 * Entradas inválidas (NaN/Infinity/negativos vindos de config ou de um randomFn
 * defeituoso) nunca vazam para o agendamento: um delay NaN no BullMQ viraria retry
 * imediato em loop, e um rand() >= 1 estouraria o teto exponencial calculado.
 */
export function computeOutboundWebhookBackoffWithJitter(
  attempt: number,
  config: OutboundWebhookBackoffConfig = {},
): number {
  const baseDelayMs = Math.max(100, positiveFinite(config.baseDelayMs, 1_000));
  const maxDelayMs = Math.max(baseDelayMs, positiveFinite(config.maxDelayMs, 60_000));
  const safeAttempt =
    typeof attempt === 'number' && Number.isFinite(attempt) ? Math.max(1, Math.floor(attempt)) : 1;

  const expCap = Math.min(maxDelayMs, baseDelayMs * 2 ** (safeAttempt - 1));
  const jitterFloor = Math.floor(expCap * 0.5);
  const jitterSpan = expCap - jitterFloor;

  const rawRand = (config.randomFn ?? Math.random)();
  const rand =
    typeof rawRand === 'number' && Number.isFinite(rawRand)
      ? Math.min(1, Math.max(0, rawRand))
      : 0.5;

  return Math.min(expCap, jitterFloor + Math.floor(rand * (jitterSpan + 1)));
}
