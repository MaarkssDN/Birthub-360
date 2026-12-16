import { beforeEach, describe, expect, it, vi } from 'vitest';

const redisState = vi.hoisted(() => ({ configured: true, fail: false, store: new Map<string, string>() }));
const cacheConnectionMock = vi.hoisted(() => ({
  exists: vi.fn(async (key: string) => {
    if (redisState.fail) throw new Error('redis down');
    return redisState.store.has(key) ? 1 : 0;
  }),
  incr: vi.fn(async (key: string) => {
    if (redisState.fail) throw new Error('redis down');
    const next = Number(redisState.store.get(key) ?? 0) + 1;
    redisState.store.set(key, String(next));
    return next;
  }),
  expire: vi.fn(async () => 1),
  set: vi.fn(async (key: string, value: string) => {
    if (redisState.fail) throw new Error('redis down');
    redisState.store.set(key, value);
    return 'OK';
  }),
  del: vi.fn(async (...keys: string[]) => keys.filter((k) => redisState.store.delete(k)).length),
  keys: vi.fn(async () => [...redisState.store.keys()]),
}));

vi.mock('../../../../src/lib/queue/redis.js', () => ({
  get redisConfigured() {
    return redisState.configured;
  },
  cacheConnection: cacheConnectionMock,
}));

import {
  __resetCircuitBreakerForTests,
  isCircuitOpen,
  recordCircuitFailure,
  recordCircuitSuccess,
} from '../../../../src/lib/ai/gateway/circuit-breaker.js';

beforeEach(async () => {
  redisState.configured = true;
  redisState.fail = false;
  redisState.store.clear();
  vi.clearAllMocks();
  await __resetCircuitBreakerForTests();
});

describe('circuit-breaker cache/Redis', () => {
  it('sem Redis configurado usa só o fallback local, sem tentar a conexão', async () => {
    redisState.configured = false;
    await recordCircuitFailure('p1');
    await recordCircuitFailure('p1');
    await recordCircuitFailure('p1');
    await expect(isCircuitOpen('p1')).resolves.toBe(true);
    expect(cacheConnectionMock.incr).not.toHaveBeenCalled();
    expect(cacheConnectionMock.exists).not.toHaveBeenCalled();
  });

  it('falhas contadas durante queda do Redis não são esquecidas quando ele volta', async () => {
    redisState.fail = true;
    await recordCircuitFailure('p2');
    await recordCircuitFailure('p2');
    await recordCircuitFailure('p2');
    redisState.fail = false;
    await expect(isCircuitOpen('p2')).resolves.toBe(true);
  });

  it('sucesso limpa Redis e fallback local', async () => {
    await recordCircuitFailure('p3');
    await recordCircuitFailure('p3');
    await recordCircuitFailure('p3');
    await expect(isCircuitOpen('p3')).resolves.toBe(true);
    await recordCircuitSuccess('p3');
    await expect(isCircuitOpen('p3')).resolves.toBe(false);
  });
});
