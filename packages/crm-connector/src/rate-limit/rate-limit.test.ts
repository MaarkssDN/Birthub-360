import { describe, expect, it } from 'vitest';
import {
  CrmRateLimiter,
  CrmRateLimitTimeoutError,
  CRM_RATE_LIMIT_PROFILES,
  DEFAULT_CRM_RATE_LIMIT_PROFILE,
} from './rate-limit.js';

const KEY = { tenantId: 'tenant-1', connectionId: 'conn-1', provider: 'bitrix' };
const PROFILE = { refillPerSecond: 2, burstCapacity: 4, interactiveReserveRatio: 0.25 };

function harness(profile = PROFILE) {
  let now = 1_700_000_000_000;
  const limiter = new CrmRateLimiter({
    now: () => now,
    sleep: async (ms) => { now += ms; },
    profiles: { bitrix: profile },
  });
  return { limiter, advance: (ms: number) => { now += ms; }, now: () => now };
}

describe('N14 quotas e rate limit por CRM (25 Tália)', () => {
  it('perfis: bitrix/hubspot conservadores e default seguro p/ provedor novo', () => {
    expect(CRM_RATE_LIMIT_PROFILES.bitrix.refillPerSecond).toBe(2);
    expect(CRM_RATE_LIMIT_PROFILES.hubspot.refillPerSecond).toBeGreaterThan(2);
    expect(DEFAULT_CRM_RATE_LIMIT_PROFILE.refillPerSecond).toBeGreaterThan(0);
  });

  it('burst inicial cabe; sync não invade a reserva interactive', () => {
    const { limiter } = harness();
    // burst 4, reserva 25% = 1 token: sync usa 3, o 4º é da lane interactive
    expect(limiter.tryAcquire(KEY).allowed).toBe(true);
    expect(limiter.tryAcquire(KEY).allowed).toBe(true);
    expect(limiter.tryAcquire(KEY).allowed).toBe(true);
    const denied = limiter.tryAcquire(KEY);
    expect(denied).toMatchObject({ allowed: false, reason: 'rate-limited' });
    expect(limiter.tryAcquire(KEY, { lane: 'interactive' }).allowed).toBe(true);
  });

  it('reposição pela taxa: retryAfterMs aponta quando o token volta', () => {
    const { limiter, advance } = harness({ refillPerSecond: 2, burstCapacity: 1, interactiveReserveRatio: 0 });
    expect(limiter.tryAcquire(KEY).allowed).toBe(true);
    const denied = limiter.tryAcquire(KEY);
    expect(denied.allowed).toBe(false);
    if (!denied.allowed) expect(denied.retryAfterMs).toBe(500); // 1 token a 2/s
    advance(500);
    expect(limiter.tryAcquire(KEY).allowed).toBe(true);
  });

  it('isolamento: tenant/conexão diferente não consome a quota do outro', () => {
    const { limiter } = harness({ refillPerSecond: 1, burstCapacity: 1, interactiveReserveRatio: 0 });
    expect(limiter.tryAcquire(KEY).allowed).toBe(true);
    expect(limiter.tryAcquire(KEY).allowed).toBe(false);
    expect(limiter.tryAcquire({ ...KEY, tenantId: 'tenant-2' }).allowed).toBe(true);
    expect(limiter.tryAcquire({ ...KEY, connectionId: 'conn-2' }).allowed).toBe(true);
    expect(limiter.tryAcquire({ ...KEY, provider: 'hubspot' }).allowed).toBe(true);
  });

  it('custo de batch consome vários tokens; custo > burst falha fechado', () => {
    const { limiter } = harness();
    expect(limiter.tryAcquire(KEY, { cost: 3, lane: 'interactive' }).allowed).toBe(true);
    expect(limiter.tryAcquire(KEY, { cost: 99 })).toMatchObject({ allowed: false, reason: 'cost-exceeds-capacity' });
    expect(() => limiter.tryAcquire(KEY, { cost: 0 })).toThrow();
  });

  it('quota diária: esgota, informa virada UTC e reseta no dia seguinte', () => {
    const { limiter, advance } = harness({ refillPerSecond: 100, burstCapacity: 100, dailyQuota: 3, interactiveReserveRatio: 0 });
    for (let i = 0; i < 3; i++) expect(limiter.tryAcquire(KEY).allowed).toBe(true);
    const denied = limiter.tryAcquire(KEY);
    expect(denied).toMatchObject({ allowed: false, reason: 'daily-quota-exhausted', dailyRemaining: 0 });
    advance(86_400_000);
    expect(limiter.tryAcquire(KEY).allowed).toBe(true);
    expect(limiter.snapshot(KEY).dailyUsed).toBe(1);
  });

  it('429 com Retry-After (segundos): cooldown drena bucket e bloqueia até lá', () => {
    const { limiter, advance } = harness();
    limiter.observeResponse(KEY, { status: 429, headers: new Headers({ 'retry-after': '30' }) });
    const denied = limiter.tryAcquire(KEY, { lane: 'interactive' });
    expect(denied).toMatchObject({ allowed: false, reason: 'cooldown', retryAfterMs: 30_000 });
    advance(30_000);
    // cooldown acabou, mas bucket foi drenado: só o refill de 30s×2/s limitado ao burst volta
    expect(limiter.tryAcquire(KEY, { lane: 'interactive' }).allowed).toBe(true);
    expect(limiter.snapshot(KEY).observed429).toBe(1);
  });

  it('429 com Retry-After HTTP-date e 429 sem header (cooldown padrão 60s)', () => {
    const { limiter, now } = harness();
    limiter.observeResponse(KEY, {
      status: 429,
      headers: new Headers({ 'retry-after': new Date(now() + 45_000).toUTCString() }),
    });
    expect(limiter.tryAcquire(KEY)).toMatchObject({ allowed: false, reason: 'cooldown', retryAfterMs: 45_000 });
    const other = { ...KEY, connectionId: 'conn-9' };
    limiter.observeResponse(other, { status: 429 });
    expect(limiter.tryAcquire(other)).toMatchObject({ allowed: false, reason: 'cooldown', retryAfterMs: 60_000 });
  });

  it('header de remaining baixo é acreditado (não infla além do provedor)', () => {
    const { limiter } = harness();
    limiter.observeResponse(KEY, { status: 200, headers: new Headers({ 'x-hubspot-ratelimit-remaining': '1' }) });
    expect(limiter.snapshot(KEY).tokensAvailable).toBe(1);
    limiter.observeResponse(KEY, { status: 200, headers: new Headers({ 'x-ratelimit-remaining': '999' }) });
    expect(limiter.snapshot(KEY).tokensAvailable).toBe(1); // nunca infla
  });

  it('acquire espera FIFO e entrega quando o token repõe', async () => {
    const { limiter } = harness({ refillPerSecond: 10, burstCapacity: 1, interactiveReserveRatio: 0 });
    await limiter.acquire(KEY);
    const order: number[] = [];
    const p1 = limiter.acquire(KEY).then(() => order.push(1));
    const p2 = limiter.acquire(KEY).then(() => order.push(2));
    await Promise.all([p1, p2]);
    expect(order).toEqual([1, 2]);
  });

  it('acquire além de maxWaitMs falha fechado com erro tipado (sem furar limite)', async () => {
    const { limiter } = harness({ refillPerSecond: 1, burstCapacity: 1, interactiveReserveRatio: 0 });
    await limiter.acquire(KEY);
    await expect(limiter.acquire(KEY, { maxWaitMs: 100 })).rejects.toBeInstanceOf(CrmRateLimitTimeoutError);
  });

  it('config inválida e chave incompleta falham cedo (fail-closed)', () => {
    expect(() => new CrmRateLimiter({ profiles: { x: { refillPerSecond: 0, burstCapacity: 1 } } })).toThrow();
    expect(() => new CrmRateLimiter({ profiles: { x: { refillPerSecond: 1, burstCapacity: 0 } } })).toThrow();
    const { limiter } = harness();
    expect(() => limiter.tryAcquire({ tenantId: '', connectionId: 'c', provider: 'bitrix' })).toThrow();
  });

  it('snapshot p/ health check: contadores sem segredo/PII', () => {
    const { limiter } = harness();
    limiter.tryAcquire(KEY);
    limiter.tryAcquire(KEY, { cost: 99 });
    const snap = limiter.snapshot(KEY);
    expect(snap).toMatchObject({ provider: 'bitrix', granted: 1, denied: 1, observed429: 0, cooldownUntilMs: null });
    expect(JSON.stringify(snap)).not.toContain('tenant-1');
  });
});
