import { describe, expect, it, vi } from 'vitest';
import { createBookingIdempotency } from '../../../../src/features/calendar/booking-idempotency';

function fakeExchange(idempotencyKey?: string, slug = 'joao-vendas') {
  const req = {
    params: { slug },
    header: (name: string) => (name === 'Idempotency-Key' ? idempotencyKey : undefined),
  } as never;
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

describe('booking idempotência pública', () => {
  it('retry com a mesma chave devolve o 201 original sem reexecutar', () => {
    const middleware = createBookingIdempotency();
    const next = vi.fn();

    const first = fakeExchange('chave-1');
    middleware(first.req, first.res, next);
    expect(next).toHaveBeenCalledTimes(1);
    (first.res as { status: (code: number) => { json: (body: unknown) => void } })
      .status(201)
      .json({ success: true, data: { activityId: 'a1' } });

    const retry = fakeExchange('chave-1');
    middleware(retry.req, retry.res, next);
    expect(next).toHaveBeenCalledTimes(1);
    expect(retry.rawRes.statusCode).toBe(201);
    expect(retry.rawRes.headers['Idempotent-Replay']).toBe('true');
    expect(retry.rawRes.body).toEqual({ success: true, data: { activityId: 'a1' } });
  });

  it('sem chave ou chave diferente executa normalmente; erro não é guardado', () => {
    const middleware = createBookingIdempotency();
    const next = vi.fn();

    const noKey = fakeExchange(undefined);
    middleware(noKey.req, noKey.res, next);

    const failed = fakeExchange('chave-2');
    middleware(failed.req, failed.res, next);
    (failed.res as { status: (code: number) => { json: (body: unknown) => void } })
      .status(409)
      .json({ success: false });

    const retryAfterError = fakeExchange('chave-2');
    middleware(retryAfterError.req, retryAfterError.res, next);
    expect(next).toHaveBeenCalledTimes(3);
  });

  it('resposta guardada expira pelo TTL', () => {
    let now = 1_000_000;
    const middleware = createBookingIdempotency({ ttlMs: 60_000, now: () => now });
    const next = vi.fn();

    const first = fakeExchange('chave-3');
    middleware(first.req, first.res, next);
    (first.res as { status: (code: number) => { json: (body: unknown) => void } })
      .status(201)
      .json({ success: true });

    now += 60_001;
    const expired = fakeExchange('chave-3');
    middleware(expired.req, expired.res, next);
    expect(next).toHaveBeenCalledTimes(2);
  });
});
