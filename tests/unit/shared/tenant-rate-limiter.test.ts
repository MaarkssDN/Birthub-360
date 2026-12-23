import { describe, expect, it, vi } from 'vitest';

vi.mock('../../../src/lib/async-context.js', () => ({
  getTenantId: () => undefined,
}));

import { TenantRateLimiter } from '../../../src/shared/middlewares/tenantRateLimiter.js';

function fakeExchange(path: string) {
  const req = { ip: '203.0.113.10', baseUrl: '/api', path } as never;
  const res = {
    setHeader: vi.fn(),
    status: vi.fn().mockReturnThis(),
    json: vi.fn(),
  } as never;
  return { req, res, next: vi.fn() };
}

describe('TenantRateLimiter', () => {
  it('rejeita windowMs/max inválidos (limite desligado silenciosamente)', () => {
    expect(() => new TenantRateLimiter({ windowMs: 0, max: 10 })).toThrow(/windowMs e max/);
    expect(() => new TenantRateLimiter({ windowMs: 1_000, max: Number.NaN })).toThrow(
      /windowMs e max/,
    );
  });

  it('limita por bucket e não cresce sem teto com paths variáveis', () => {
    const limiter = new TenantRateLimiter({ windowMs: 60_000, max: 1 });
    const handler = limiter.getRateLimiter();

    const first = fakeExchange('/leads');
    handler(first.req, first.res, first.next);
    expect(first.next).toHaveBeenCalledTimes(1);

    const second = fakeExchange('/leads');
    handler(second.req, second.res, second.next);
    expect(second.next).not.toHaveBeenCalled();

    for (let i = 0; i < 10_050; i++) {
      const exchange = fakeExchange(`/p${i}`);
      handler(exchange.req, exchange.res, exchange.next);
    }
    const buckets = (limiter as unknown as { buckets: Map<string, unknown> }).buckets;
    expect(buckets.size).toBeLessThanOrEqual(10_000);
  });
});
