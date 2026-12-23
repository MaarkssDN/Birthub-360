import { describe, expect, it, vi } from 'vitest';
import { closeWorkersGracefully } from '../../../../src/lib/queue/gracefulShutdown.js';
import { TenantConcurrencyLimiter } from '../../../../src/lib/queue/tenantConcurrency.js';

function deferred<T = void>() {
  let resolve!: (value: T) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('TenantConcurrencyLimiter', () => {
  it('rejeita teto inválido', () => {
    expect(() => new TenantConcurrencyLimiter(0)).toThrow();
    expect(() => new TenantConcurrencyLimiter(1.5)).toThrow();
  });

  it('limita por tenant sem bloquear outros tenants (noisy neighbor)', async () => {
    const limiter = new TenantConcurrencyLimiter(2);
    const gates = [deferred(), deferred(), deferred()];
    const started: string[] = [];

    const runs = gates.map((gate, i) =>
      limiter.run('org-a', async () => {
        started.push(`a${i}`);
        await gate.promise;
      }),
    );
    // Terceiro job do tenant A aguarda; tenant B entra na hora.
    const runB = limiter.run('org-b', async () => {
      started.push('b0');
    });

    await vi.waitFor(() => expect(started).toContain('b0'));
    expect(started).toEqual(['a0', 'a1', 'b0']);
    expect(limiter.activeFor('org-a')).toBe(2);
    expect(limiter.waitingFor('org-a')).toBe(1);

    gates[0].resolve();
    await vi.waitFor(() => expect(started).toContain('a2'));
    gates[1].resolve();
    gates[2].resolve();
    await Promise.all([...runs, runB]);
    expect(limiter.activeFor('org-a')).toBe(0);
    expect(limiter.waitingFor('org-a')).toBe(0);
  });

  it('libera o slot mesmo quando fn lança', async () => {
    const limiter = new TenantConcurrencyLimiter(1);
    await expect(
      limiter.run('org-a', async () => {
        throw new Error('falhou');
      }),
    ).rejects.toThrow('falhou');
    expect(limiter.activeFor('org-a')).toBe(0);
    await expect(limiter.run('org-a', async () => 'ok')).resolves.toBe('ok');
  });

  it('respeita FIFO dentro do tenant', async () => {
    const limiter = new TenantConcurrencyLimiter(1);
    const order: number[] = [];
    const first = deferred();
    const runs = [
      limiter.run('org-a', async () => {
        await first.promise;
        order.push(0);
      }),
      limiter.run('org-a', async () => {
        order.push(1);
      }),
      limiter.run('org-a', async () => {
        order.push(2);
      }),
    ];
    first.resolve();
    await Promise.all(runs);
    expect(order).toEqual([0, 1, 2]);
  });
});

describe('closeWorkersGracefully', () => {
  it('fecha em paralelo, ignora nulos e reporta fechados', async () => {
    const closeA = vi.fn(async () => undefined);
    const closeB = vi.fn(async () => undefined);
    const report = await closeWorkersGracefully([{ close: closeA }, null, { close: closeB }], {
      timeoutMs: 1_000,
    });
    expect(report).toEqual({ closed: 2, forced: 0, failed: 0 });
    expect(closeA).toHaveBeenCalledTimes(1);
    expect(closeB).toHaveBeenCalledTimes(1);
  });

  it('força worker que estoura o teto (job travado não segura o shutdown)', async () => {
    const close = vi.fn((force?: boolean) =>
      force ? Promise.resolve() : new Promise(() => undefined),
    );
    const report = await closeWorkersGracefully([{ close }], { timeoutMs: 20 });
    expect(report).toEqual({ closed: 0, forced: 1, failed: 0 });
    expect(close).toHaveBeenCalledWith(true);
  });

  it('erro de um worker não impede os demais', async () => {
    const report = await closeWorkersGracefully(
      [
        {
          close: async () => {
            throw new Error('redis fora');
          },
        },
        { close: async () => undefined },
      ],
      { timeoutMs: 1_000 },
    );
    expect(report).toEqual({ closed: 1, forced: 0, failed: 1 });
  });
});
