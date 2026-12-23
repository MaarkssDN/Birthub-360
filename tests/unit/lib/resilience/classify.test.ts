import { describe, expect, it, vi } from 'vitest';
import { isRetryableError, TimeoutError, withTimeout } from '../../../../src/lib/resilience/classify.js';

describe('isRetryableError (Agente 24 — Ivo)', () => {
  it('transitórios: rede, 408/429/5xx', () => {
    expect(isRetryableError(Object.assign(new Error('x'), { code: 'ECONNRESET' }))).toBe(true);
    expect(isRetryableError({ status: 429 })).toBe(true);
    expect(isRetryableError({ status: 503 })).toBe(true);
    expect(isRetryableError({ statusCode: 408 })).toBe(true);
  });

  it('permanentes: 4xx e AbortError nunca retentam', () => {
    expect(isRetryableError({ status: 400 })).toBe(false);
    expect(isRetryableError({ status: 401 })).toBe(false);
    expect(isRetryableError({ status: 404 })).toBe(false);
    expect(isRetryableError(Object.assign(new Error('x'), { name: 'AbortError' }))).toBe(false);
  });

  it('desconhecido é transitório (teto de tentativas protege)', () => {
    expect(isRetryableError(new Error('???'))).toBe(true);
  });
});

describe('withTimeout (Agente 24 — Ivo)', () => {
  it('retorna o valor quando a operação termina antes', async () => {
    await expect(withTimeout(async () => 'ok', 1_000)).resolves.toBe('ok');
  });

  it('estoura TimeoutError e aborta o signal da operação', async () => {
    const seen: AbortSignal[] = [];
    const slow = (signal: AbortSignal) => {
      seen.push(signal);
      return new Promise<string>(() => {});
    };
    await expect(withTimeout(slow, 10)).rejects.toBeInstanceOf(TimeoutError);
    expect(seen[0].aborted).toBe(true);
  });

  it('timeout inválido não vira "sem timeout" nem erro imediato', async () => {
    const fn = vi.fn(async () => 'ok');
    await expect(withTimeout(fn, Number.NaN)).resolves.toBe('ok');
    expect(fn).toHaveBeenCalledOnce();
  });
});

import { retryAfterMs } from '../../../../src/lib/resilience/classify.js';

describe('retryAfterMs', () => {
  it('segundos, ms explícito e header viram piso com teto de 5min', () => {
    expect(retryAfterMs({ retryAfter: 2 })).toBe(2000);
    expect(retryAfterMs({ retryAfterMs: 1500 })).toBe(1500);
    expect(retryAfterMs({ headers: { 'retry-after': '3' } })).toBe(3000);
    expect(retryAfterMs({ retryAfter: 3600 })).toBe(300_000);
  });

  it('HTTP-date e valores inválidos', () => {
    const now = new Date('2026-12-16T00:00:00Z');
    expect(retryAfterMs({ retryAfter: 'Wed, 16 Dec 2026 00:00:10 GMT' }, now)).toBe(10_000);
    expect(retryAfterMs({ retryAfter: 'lixo' })).toBeNull();
    expect(retryAfterMs(new Error('x'))).toBeNull();
  });
});
