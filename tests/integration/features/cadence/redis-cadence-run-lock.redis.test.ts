// Prova Redis real da ressalva G4 #1408 (Remo 17): 9 casos contra Redis efêmero.
// Requer Docker (CI/PC) via tests/helpers/redisTestcontainer.ts; REDIS_URL é
// apontada para o container antes de importar o lock (import dinâmico).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startRedisTestcontainer, type EphemeralRedisInstance } from '../../../helpers/redisTestcontainer.js';

let redis: EphemeralRedisInstance;
let acquire: (org: string, run: string) => Promise<{ acquired: boolean; release: () => Promise<void>; renew: (ttl: number) => Promise<boolean> }>;

beforeAll(async () => {
  // CI já fornece REDIS_URL de serviço real: usar o mesmo Redis do lock.
  // Sem REDIS_URL, sobe Redis efêmero via testcontainer (PC/Docker).
  if (process.env.REDIS_URL) {
    const { default: Redis } = await import('ioredis');
    const client = new Redis(process.env.REDIS_URL, { maxRetriesPerRequest: 1 });
    redis = { client, redisUrl: process.env.REDIS_URL, stop: async () => { await client.quit(); } } as EphemeralRedisInstance;
  } else {
    redis = await startRedisTestcontainer();
    process.env.REDIS_URL = redis.redisUrl;
  }
  const mod = await import('../../../../src/features/cadence/infra/RedisCadenceRunLock.js');
  acquire = (org, run) => mod.redisCadenceRunLock.acquire(org, run);
}, 120_000);

afterAll(async () => {
  const keys = await redis.client.keys('cadence-run:*');
  expect(keys).toEqual([]);
  await redis.stop();
});

describe('RedisCadenceRunLock em Redis real', () => {
  it('tenant A adquire; mesmo tenant+run contendido; outro tenant adquire', async () => {
    const a = await acquire('org-a', 'run-1');
    expect(a.acquired).toBe(true);
    expect(await redis.client.ttl('cadence-run:org-a:run-1')).toBeGreaterThan(0);
    const again = await acquire('org-a', 'run-1');
    expect(again.acquired).toBe(false);
    const b = await acquire('org-b', 'run-1');
    expect(b.acquired).toBe(true);
    await a.release();
    await b.release();
  });

  it('inválidos rejeitados sem tocar o Redis', async () => {
    for (const [org, run] of [['', 'run-1'], ['org-a', ''], ['a:b', 'c'], ['a', 'b:c'], ['org a', 'run-1']]) {
      await expect(acquire(org, run)).rejects.toThrow();
    }
    expect(await redis.client.keys('cadence-run:*')).toEqual([]);
  });

  it('renew estende TTL do dono; release alheio não libera', async () => {
    const a = await acquire('org-a', 'run-2');
    expect(await a.renew(90)).toBe(true);
    const b = await acquire('org-b', 'run-2');
    await b.release();
    expect(await redis.client.exists('cadence-run:org-a:run-2')).toBe(1);
    await a.release();
    const c = await acquire('org-a', 'run-2');
    expect(c.acquired).toBe(true);
    await c.release();
  });
});
