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

  it('newcomer entre release e wakeup não fura a fila nem estoura maxConcurrent (B2)', async () => {
    const bulkhead = createBulkhead('provider', { maxConcurrent: 1, maxWaiting: 2 });
    const started: string[] = [];
    let concurrent = 0;
    let maxConcurrentSeen = 0;
    const track = (label: string, gate: ReturnType<typeof deferred<string>>) => async () => {
      started.push(label);
      concurrent += 1;
      maxConcurrentSeen = Math.max(maxConcurrentSeen, concurrent);
      try {
        return await gate.promise;
      } finally {
        concurrent -= 1;
      }
    };
    const drainMicrotasks = () => new Promise((resolve) => setTimeout(resolve, 0));

    const first = deferred<string>();
    const second = deferred<string>();
    const newcomer = deferred<string>();
    // `first` sem wrapper: o release acontece na primeira microtask após o
    // resolve, e o newcomer agendado em seguida cai exatamente entre o
    // release e o wakeup do waiter — a janela da corrida B2.
    const p1 = bulkhead.run(() => first.promise);
    const p2 = bulkhead.run(track('second', second));
    await drainMicrotasks();
    expect(bulkhead.active).toBe(1);
    expect(bulkhead.waiting).toBe(1);

    let pNewcomer: Promise<string> | undefined;
    first.resolve('first');
    queueMicrotask(() => {
      pNewcomer = bulkhead.run(track('newcomer', newcomer));
    });
    await drainMicrotasks();

    // O slot foi transferido ao waiter: newcomer espera atrás, active segue 1.
    expect(started).toEqual(['second']);
    expect(bulkhead.active).toBe(1);
    expect(bulkhead.waiting).toBe(1);
    expect(maxConcurrentSeen).toBe(1);

    second.resolve('second');
    await expect(p1).resolves.toBe('first');
    await expect(p2).resolves.toBe('second');
    await drainMicrotasks();
    // Só depois do waiter liberar é que o newcomer entra.
    expect(started).toEqual(['second', 'newcomer']);
    newcomer.resolve('newcomer');
    await expect(pNewcomer).resolves.toBe('newcomer');
    expect(maxConcurrentSeen).toBe(1);
    expect(bulkhead.active).toBe(0);
    expect(bulkhead.waiting).toBe(0);
  });

  it('BulkheadFullError é 503 (retryable pela classificação)', () => {
    expect(new BulkheadFullError('x').status).toBe(503);
  });
});
