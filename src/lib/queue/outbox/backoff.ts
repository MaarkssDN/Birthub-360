export interface BackoffPolicy {
  baseMs: number;
  maxMs: number;
  maxAttempts: number;
}

export const DEFAULT_BACKOFF: BackoffPolicy = { baseMs: 1_000, maxMs: 5 * 60_000, maxAttempts: 8 };

/** Backoff exponencial com "full jitter": delay = random(0, min(max, base * 2^(attempt-1))). */
export function computeBackoffMs(
  attempt: number,
  policy: BackoffPolicy = DEFAULT_BACKOFF,
  random: () => number = Math.random,
): number {
  // Política/entrada inválida nunca vira delay NaN, negativo ou infinito:
  // NaN em setTimeout/BullMQ degrada para retry imediato em loop quente.
  const baseMs =
    Number.isFinite(policy.baseMs) && policy.baseMs > 0 ? policy.baseMs : DEFAULT_BACKOFF.baseMs;
  const maxMs =
    Number.isFinite(policy.maxMs) && policy.maxMs > 0 ? policy.maxMs : DEFAULT_BACKOFF.maxMs;
  const n = Number.isFinite(attempt) ? Math.max(1, Math.floor(attempt)) : 1;
  const cap = Math.min(maxMs, baseMs * 2 ** Math.min(n - 1, 30));
  const r = random();
  const unit = Number.isFinite(r) ? Math.min(1, Math.max(0, r)) : 0;
  return Math.floor(unit * cap);
}
