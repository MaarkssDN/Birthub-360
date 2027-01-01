import { describe, expect, it } from 'vitest';
import { BulkheadFullError, createBulkhead } from '../../../../src/lib/resilience/bulkhead.js';

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

describe('bulkhead (Agente 24 — Ivo)', () => {
  it('limita concorrência e enfileira até o teto de espera', async () => {
    const bulkhead = createBulkhead('provider', { maxConcurrent: 1, maxWaiting: 1 });
    const first = deferred<string>();
    const p1 = bulkhead.run(() => first.promise);
    const p2 = bulkhead.run(async () => 'second');
    expect(bulkhead.active).toBe(1);
    expect(bulkhead.waiting).toBe(1);
    await expect(bulkhead.run(async () => 'third')).rejects.toBeInstanceOf(BulkheadFullError);
    first.resolve('first');
    await expect(p1).resolves.toBe('first');
    await expect(p2).resolves.toBe('second');
    expect(bulkhead.active).toBe(0);
  });

  it('erro da operação libera o slot', async () => {
    const bulkhead = createBulkhead('provider', { maxConcurrent: 1, maxWaiting: 0 });
    await expect(
      bulkhead.run(async () => {
        throw new Error('down');
      }),
    ).rejects.toThrow('down');
    await expect(bulkhead.run(async () => 'ok')).resolves.toBe('ok');
  });

  it('BulkheadFullError é 503 (retryable pela classificação)', () => {
    expect(new BulkheadFullError('x').status).toBe(503);
  });
});
