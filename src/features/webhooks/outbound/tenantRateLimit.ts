/**
 * Limite de vazão por tenant+endpoint (Lia 29, 5ª frente) — token bucket
 * determinístico com relógio injetado.
 *
 * Sem isto, um tenant ruidoso (ou um endpoint lento acumulando retry) consome
 * a fila inteira e atrasa a entrega dos demais: justiça entre tenants é parte
 * do isolamento. Cada (organizationId, endpointId) tem balde próprio; estourar
 * o de um nunca consome o de outro. Referência em memória do contrato que um
 * adapter Redis deve cumprir atomicamente.
 */

export interface TenantRateLimitResult {
  allowed: boolean;
  /** Ms até o próximo token quando negado; 0 quando permitido. */
  retryAfterMs: number;
  remaining: number;
}

interface Bucket {
  tokens: number;
  updatedAtMs: number;
}

export class TenantEndpointRateLimiter {
  private readonly buckets = new Map<string, Bucket>();
  private readonly capacity: number;
  private readonly refillPerSecond: number;

  constructor(options: { capacity?: number; refillPerSecond?: number } = {}) {
    this.capacity = positive(options.capacity, 20);
    this.refillPerSecond = positive(options.refillPerSecond, 5);
  }

  tryAcquire(input: {
    organizationId: string;
    endpointId: string;
    nowMs: number;
  }): TenantRateLimitResult {
    const organizationId = requireNonEmpty(input.organizationId, 'organizationId');
    const endpointId = requireNonEmpty(input.endpointId, 'endpointId');
    const nowMs = Number.isFinite(input.nowMs) ? input.nowMs : Date.now();
    const key = JSON.stringify([organizationId, endpointId]);

    const bucket = this.buckets.get(key) ?? { tokens: this.capacity, updatedAtMs: nowMs };
    const elapsedSeconds = Math.max(0, nowMs - bucket.updatedAtMs) / 1_000;
    bucket.tokens = Math.min(this.capacity, bucket.tokens + elapsedSeconds * this.refillPerSecond);
    bucket.updatedAtMs = nowMs;

    if (bucket.tokens >= 1) {
      bucket.tokens -= 1;
      this.buckets.set(key, bucket);
      return { allowed: true, retryAfterMs: 0, remaining: Math.floor(bucket.tokens) };
    }
    this.buckets.set(key, bucket);
    const missing = 1 - bucket.tokens;
    return {
      allowed: false,
      retryAfterMs: Math.ceil((missing / this.refillPerSecond) * 1_000),
      remaining: 0,
    };
  }

  /** Remove baldes cheios e parados (higiene; balde cheio == balde inexistente). */
  prune(nowMs: number): number {
    let removed = 0;
    for (const [key, bucket] of this.buckets) {
      const elapsedSeconds = Math.max(0, nowMs - bucket.updatedAtMs) / 1_000;
      if (bucket.tokens + elapsedSeconds * this.refillPerSecond >= this.capacity) {
        this.buckets.delete(key);
        removed += 1;
      }
    }
    return removed;
  }
}

function positive(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback;
}

function requireNonEmpty(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`Rate limit ${field} is required (no anonymous bucket)`);
  }
  return value.trim();
}
