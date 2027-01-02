import { beforeEach, describe, expect, it, vi } from 'vitest';

const redisState = vi.hoisted(() => ({ configured: true, store: new Map<string, string>() }));
const aggregateMock = vi.hoisted(() => vi.fn(async () => ({ _sum: { tokens: 123 } })));
const cacheConnectionMock = vi.hoisted(() => ({
  get: vi.fn(async (key: string) => redisState.store.get(key) ?? null),
  set: vi.fn(async (key: string, value: string) => {
    redisState.store.set(key, value);
    return 'OK';
  }),
  del: vi.fn(async (key: string) => (redisState.store.delete(key) ? 1 : 0)),
  eval: vi.fn(async (_script: string, _n: number, key: string, delta: string) => {
    if (!redisState.store.has(key)) return 0;
    const next = Number(redisState.store.get(key)) + Number(delta);
    redisState.store.set(key, String(next));
    return next;
  }),
}));

vi.mock('@opentelemetry/api', () => ({
  metrics: {
    getMeter: () => ({
      createCounter: () => ({ add: vi.fn() }),
      createHistogram: () => ({ record: vi.fn() }),
    }),
  },
  trace: { getTracer: () => ({ startSpan: () => ({ end: vi.fn(), setAttribute: vi.fn() }) }) },
}));
vi.mock('../../../../src/lib/async-context.js', () => ({
  requestContext: { getStore: () => undefined, run: (_c: unknown, fn: () => unknown) => fn() },
}));
vi.mock('../../../../src/lib/langfuse.js', () => ({ getLangfuseClient: () => null }));
vi.mock('../../../../src/lib/logger.js', () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));
vi.mock('../../../../src/lib/prisma.js', () => ({
  prisma: { aILog: { aggregate: aggregateMock, groupBy: vi.fn() }, organization: { findUnique: vi.fn() } },
}));
vi.mock('../../../../src/lib/queue/redis.js', () => ({
  get redisConfigured() {
    return redisState.configured;
  },
  cacheConnection: cacheConnectionMock,
}));
vi.mock('../../../../src/shared/middlewares/errorHandler.js', () => ({
  AppError: class extends Error {
    constructor(message: string, public statusCode = 500) {
      super(message);
    }
  },
}));
vi.mock('../../../../src/lib/ai/metrics.js', () => ({
  recordTokenQuotaAlert: vi.fn(),
  recordTokenQuotaBlocked: vi.fn(),
  recordTokenQuotaFailOpen: vi.fn(),
  recordTokenQuotaFallback: vi.fn(),
  recordTokenUsage: vi.fn(),
  setTokenQuotaLimitGauge: vi.fn(),
}));

import {
  __resetTokenQuotaCacheForTests,
  TokenQuotaService,
} from '../../../../src/lib/ai/finops/tokenQuota.service.js';

beforeEach(() => {
  redisState.configured = true;
  redisState.store.clear();
  vi.clearAllMocks();
  aggregateMock.mockResolvedValue({ _sum: { tokens: 123 } });
  __resetTokenQuotaCacheForTests();
});

describe('TokenQuotaService cache', () => {
  it('uso cacheado corrompido (NaN) é expulso e recalculado', async () => {
    const service = new TokenQuotaService();
    cacheConnectionMock.get.mockResolvedValueOnce('abc');
    await expect(service.getMonthlyTokenUsage('org-nan')).resolves.toBe(123);
    expect(cacheConnectionMock.del).toHaveBeenCalledWith(expect.stringContaining('org-nan'));
  });

  it('recordUsage incrementa atomicamente só se a chave existir', async () => {
    const service = new TokenQuotaService();
    await service.recordUsage({ organizationId: 'org-a', model: 'm', tokens: 16 });
    expect(cacheConnectionMock.eval).toHaveBeenCalledWith(
      expect.stringContaining("redis.call('incrby'"),
      1,
      expect.stringContaining('org-a'),
      '16',
    );
    expect(redisState.store.size).toBe(0);
  });
});
