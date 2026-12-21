/**
 * Rate-limit das rotas públicas de booking (R7) — token bucket puro e
 * determinístico (relógio injetado). O estado por chave (IP+slug ou
 * token) é do wiring (memória/Redis); aqui só a decisão, para ser
 * testável sem I/O. Limites são parâmetros de quem chama — nenhum número
 * de produto é presumido neste módulo.
 */
export interface TokenBucketState {
  tokens: number;
  updatedAtMs: number;
}

export interface TokenBucketConfig {
  capacity: number;
  refillPerSecond: number;
}

export interface RateLimitDecision {
  allowed: boolean;
  state: TokenBucketState;
  /** Segundos até liberar 1 token (0 quando allowed). */
  retryAfterSeconds: number;
}

export function consumeToken(
  state: TokenBucketState | null,
  config: TokenBucketConfig,
  nowMs: number,
): RateLimitDecision {
  const capacity = Math.max(1, Math.floor(config.capacity));
  const refill = Math.max(0, config.refillPerSecond);
  const current = state ?? { tokens: capacity, updatedAtMs: nowMs };
  const elapsedSeconds = Math.max(0, (nowMs - current.updatedAtMs) / 1000);
  const available = Math.min(capacity, current.tokens + elapsedSeconds * refill);

  if (available >= 1) {
    return {
      allowed: true,
      state: { tokens: available - 1, updatedAtMs: nowMs },
      retryAfterSeconds: 0,
    };
  }
  const missing = 1 - available;
  return {
    allowed: false,
    state: { tokens: available, updatedAtMs: nowMs },
    retryAfterSeconds: refill > 0 ? Math.ceil(missing / refill) : Number.POSITIVE_INFINITY,
  };
}
