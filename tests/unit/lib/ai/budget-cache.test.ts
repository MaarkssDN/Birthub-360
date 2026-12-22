import { beforeEach, describe, expect, it, vi } from 'vitest';

const redisState = vi.hoisted(() => ({ configured: true, store: new Map<string, string>() }));
const aggregateMock = vi.hoisted(() => vi.fn(async () => ({ _sum: { cost: 999_999 } })));
const cacheConnectionMock = vi.hoisted(() => ({
  get: vi.fn(async (key: string) => redisState.store.get(key) ?? null),
  set: vi.fn(async (key: string, value: string) => {
    redisState.store.set(key, value);
    return 'OK';
  }),
  del: vi.fn(async (key: string) => (redisState.store.delete(key) ? 1 : 0)),
}));

vi.mock('../../../../src/config/env.js', () => ({
  env: { AI_MONTHLY_BUDGET_USD: 100, AI_DEFAULT_MONTHLY_BUDGET_USD: 100 },
}));
vi.mock('../../../../src/shared/middlewares/errorHandler.js', () => ({
  AppError: class extends Error {
    constructor(message: string, public statusCode = 500) {
      super(message);
    }
  },
}));
vi.mock('../../../../src/lib/async-context.js', () => ({
  requestContext: {
    run: (_ctx: unknown, fn: () => unknown) => fn(),
    getStore: () => undefined,
  },
}));
vi.mock('../../../../src/lib/logger.js', () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));
vi.mock('../../../../src/lib/prisma.js', () => ({
  prisma: { aILog: { aggregate: aggregateMock }, organization: { findUnique: vi.fn() } },
}));
vi.mock('../../../../src/lib/queue/redis.js', () => ({
  get redisConfigured() {
    return redisState.configured;
  },
  cacheConnection: cacheConnectionMock,
}));
vi.mock('../../../../src/lib/ai/metrics.js', () => ({
  recordAiBudgetBlocked: vi.fn(),
  recordOrgAiBudgetBlocked: vi.fn(),
}));

import {
  __resetAiBudgetCacheForTests,
  AiBudgetExceededError,
  assertAiBudgetNotExceeded,
  getMonthCostUsd,
} from '../../../../src/lib/ai/budget.js';

beforeEach(async () => {
  redisState.configured = true;
  redisState.store.clear();
  vi.clearAllMocks();
  aggregateMock.mockResolvedValue({ _sum: { cost: 999_999 } });
  await __resetAiBudgetCacheForTests();
});

describe('ai/budget cache', () => {
  it('custo cacheado corrompido (NaN) não desliga o teto: expulsa e recalcula', async () => {
    redisState.store.set('ai-gateway:budget:month-cost-usd', 'abc');
    const err = await assertAiBudgetNotExceeded().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AiBudgetExceededError);
    expect(aggregateMock).toHaveBeenCalledTimes(1);
    expect(redisState.store.get('ai-gateway:budget:month-cost-usd')).toBe('999999');
  });

  it('custo cacheado negativo também é expulso e recalculado', async () => {
    redisState.store.set('ai-gateway:budget:month-cost-usd', '-5');
    aggregateMock.mockResolvedValue({ _sum: { cost: 42 } });
    await expect(getMonthCostUsd()).resolves.toBe(42);
  });

  it('sem Redis configurado não tenta a conexão', async () => {
    redisState.configured = false;
    aggregateMock.mockResolvedValue({ _sum: { cost: 42 } });
    await expect(getMonthCostUsd()).resolves.toBe(42);
    expect(cacheConnectionMock.get).not.toHaveBeenCalled();
    expect(cacheConnectionMock.set).not.toHaveBeenCalled();
  });
});
