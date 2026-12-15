import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  startRedisTestcontainer,
  type EphemeralRedisInstance,
} from '../helpers/redisTestcontainer';
import { createRedisSwarmSlotStore } from '../../src/features/intelligence/services/swarmConcurrency.service.js';

// Prova de container do slot distribuído do enxame (Clara Lote 2, convergência
// 17 Remo): os scripts Lua reais contra Redis/Valkey real, sem fake. Fecha o
// buraco "Lua só provado manualmente" — no CI com RUN_INFRA_TESTS=1 isto roda;
// skip aqui conta como NÃO EXECUTADO, nunca verde.
const runContainerTests = process.env.RUN_INFRA_TESTS === '1';
const suite = runContainerTests ? describe : describe.skip;

suite('swarm slot distribuído — Lua contra Redis real', () => {
  let redis: EphemeralRedisInstance;
  let store: ReturnType<typeof createRedisSwarmSlotStore>;

  beforeAll(async () => {
    redis = await startRedisTestcontainer();
    store = createRedisSwarmSlotStore(redis.client as never);
  });

  afterAll(async () => {
    await redis?.stop();
  });

  it('duplicate na mesma org, outra org adquire, anti-fura-fila e promoção FIFO', async () => {
    const now = Date.now();
    await expect(store.tryAcquire('org-c1', 's1', 't1', 1, 60_000, now, 60_000)).resolves.toEqual(
      { kind: 'acquired' },
    );
    await expect(store.tryAcquire('org-c1', 's1', 't2', 1, 60_000, now, 60_000)).resolves.toEqual(
      { kind: 'duplicate' },
    );
    await expect(store.tryAcquire('org-c2', 's1', 't2', 1, 60_000, now, 60_000)).resolves.toEqual(
      { kind: 'acquired' },
    );
    await expect(store.tryAcquire('org-c1', 'waiter', 'tw', 1, 60_000, now, 60_000)).resolves.toEqual(
      { kind: 'waiting', position: 1 },
    );
    await store.release('org-c1', 's1', 't1');
    // Capacidade livre com fila esperando: recém-chegado enfileira atrás.
    await expect(
      store.tryAcquire('org-c1', 'newcomer', 'tn', 1, 60_000, now + 1, 60_000),
    ).resolves.toEqual({ kind: 'waiting', position: 2 });
    await expect(store.tryPromote('org-c1', 'waiter', 'tw', 1, 60_000, now + 2, 60_000)).resolves.toBe(
      true,
    );
    await expect(store.counts('org-c1', now + 3, 60_000)).resolves.toEqual({
      active: 1,
      waiting: 1,
    });
  });

  it('heartbeat renova só o dono; sem renovar, slot expira e libera', async () => {
    const now = Date.now();
    await store.tryAcquire('org-c3', 's1', 'tok', 1, 600, now, 60_000);
    await expect(store.renew('org-c3', 's1', 'errado', 600, now + 100)).resolves.toBe(false);
    await expect(store.renew('org-c3', 's1', 'tok', 600, now + 400)).resolves.toBe(true);
    await expect(store.tryAcquire('org-c3', 's1', 'outro', 1, 600, now + 800, 60_000)).resolves.toEqual(
      { kind: 'duplicate' },
    );
    await new Promise((r) => setTimeout(r, 1_100));
    await expect(store.renew('org-c3', 's1', 'tok', 600, Date.now())).resolves.toBe(false);
    await expect(
      store.tryAcquire('org-c3', 's1', 'novo', 1, 600, Date.now(), 60_000),
    ).resolves.toEqual({ kind: 'acquired' });
  });

  it('waiter morto é podado por stale; waiter vivo renova e promove', async () => {
    const now = Date.now();
    await store.tryAcquire('org-c4', 'holder', 't0', 1, 60_000, now, 60_000);
    await store.tryAcquire('org-c4', 'morto', 'tm', 1, 60_000, now, 60_000);
    await expect(store.counts('org-c4', now + 11_000, 60_000)).resolves.toEqual({
      active: 1,
      waiting: 0,
    });
    await store.tryAcquire('org-c4', 'vivo', 'tv', 1, 60_000, now, 60_000);
    await store.tryPromote('org-c4', 'vivo', 'tv', 1, 60_000, now + 9_000, 60_000);
    await expect(store.counts('org-c4', now + 15_000, 60_000)).resolves.toEqual({
      active: 1,
      waiting: 1,
    });
    await store.release('org-c4', 'holder', 't0');
    await expect(store.tryPromote('org-c4', 'vivo', 'tv', 1, 60_000, now + 16_000, 60_000)).resolves.toBe(
      true,
    );
  });

  it('cancelWait só pelo dono do token', async () => {
    const now = Date.now();
    await store.tryAcquire('org-c5', 'holder', 't0', 1, 60_000, now, 60_000);
    await store.tryAcquire('org-c5', 'waiter', 'tw', 1, 60_000, now, 60_000);
    await store.cancelWait('org-c5', 'waiter', 'errado');
    await expect(store.counts('org-c5', now + 1, 60_000)).resolves.toEqual({
      active: 1,
      waiting: 1,
    });
    await store.cancelWait('org-c5', 'waiter', 'tw');
    await expect(store.counts('org-c5', now + 2, 60_000)).resolves.toEqual({
      active: 1,
      waiting: 0,
    });
  });
});
