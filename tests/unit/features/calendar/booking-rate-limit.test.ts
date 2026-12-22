import { describe, expect, it, vi } from 'vitest';
import { createBookingRateLimiter } from '../../../../src/features/calendar/booking-rate-limit';

function fakeReqRes(ip = '203.0.113.10', slug = 'joao-vendas', method = 'POST') {
  const req = { method, ip, params: { slug } } as never;
  const res = {
    statusCode: 200,
    body: undefined as unknown,
    headers: {} as Record<string, string>,
    setHeader(name: string, value: string) {
      this.headers[name] = value;
    },
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(payload: unknown) {
      this.body = payload;
      return this;
    },
  };
  return { req, res: res as never, rawRes: res };
}

describe('booking rate limit público', () => {
  it('permite até o teto e devolve 429 com Retry-After depois', () => {
    let now = 1_000_000;
    const limiter = createBookingRateLimiter({
      windowMs: 60_000,
      maxRequests: 3,
      now: () => now,
      force: true,
    });
    const next = vi.fn();

    for (let attempt = 0; attempt < 3; attempt += 1) {
      const { req, res } = fakeReqRes();
      limiter(req, res, next);
    }
    expect(next).toHaveBeenCalledTimes(3);

    const blocked = fakeReqRes();
    limiter(blocked.req, blocked.res, next);
    expect(next).toHaveBeenCalledTimes(3);
    expect(blocked.rawRes.statusCode).toBe(429);
    expect(blocked.rawRes.headers['Retry-After']).toBe('60');

    now += 60_001;
    const afterWindow = fakeReqRes();
    limiter(afterWindow.req, afterWindow.res, next);
    expect(next).toHaveBeenCalledTimes(4);
  });

  it('IP ou slug diferente não compartilha a janela', () => {
    const limiter = createBookingRateLimiter({ windowMs: 60_000, maxRequests: 1, force: true });
    const next = vi.fn();
    const first = fakeReqRes();
    limiter(first.req, first.res, next);
    const otherIp = fakeReqRes('203.0.113.11');
    limiter(otherIp.req, otherIp.res, next);
    const otherSlug = fakeReqRes('203.0.113.10', 'maria-vendas');
    limiter(otherSlug.req, otherSlug.res, next);
    expect(next).toHaveBeenCalledTimes(3);
  });
});
