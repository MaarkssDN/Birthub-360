import { beforeEach, describe, expect, it, vi } from 'vitest';

const redisState = vi.hoisted(() => ({ configured: true, store: new Map<string, string>() }));
const cacheConnectionMock = vi.hoisted(() => ({
  get: vi.fn(async (key: string) => redisState.store.get(key) ?? null),
  setex: vi.fn(async (key: string, _ttl: number, value: string) => {
    redisState.store.set(key, value);
    return 'OK';
  }),
  del: vi.fn(async (key: string) => (redisState.store.delete(key) ? 1 : 0)),
}));

vi.mock('../../../../src/lib/queue/redis.js', () => ({
  get redisConfigured() {
    return redisState.configured;
  },
  cacheConnection: cacheConnectionMock,
}));
vi.mock('../../../../src/lib/prisma.js', () => ({
  prisma: {
    lead: { groupBy: vi.fn(async () => []) },
    activity: { groupBy: vi.fn(async () => []) },
  },
}));

import { AnalyticsService } from '../../../../src/features/analytics/analytics.service.js';

beforeEach(() => {
  redisState.configured = true;
  redisState.store.clear();
  vi.clearAllMocks();
});

function stubbedService(): AnalyticsService {
  const service = new AnalyticsService();
  const anyService = service as unknown as Record<string, unknown>;
  anyService.overview = vi.fn(async () => ({ totalCompanies: 1, totalContacts: 0, totalActivities: 0 }));
  anyService.funnel = vi.fn(async () => []);
  anyService.monthly = vi.fn(async () => []);
  anyService.performanceReport = vi.fn(async () => []);
  anyService.callHeatmap = vi.fn(async () => []);
  anyService.tmqMetric = vi.fn(async () => null);
  anyService.lostReasons = vi.fn(async () => []);
  return service;
}

describe('AnalyticsService.dashboard cache', () => {
  it('hit na cacheConnection devolve sem tocar o banco', async () => {
    redisState.store.set('analytics:dash:org-1:6', JSON.stringify({ cached: true }));
    const service = new AnalyticsService();
    await expect(service.dashboard('org-1', 6)).resolves.toEqual({ cached: true });
    expect(cacheConnectionMock.get).toHaveBeenCalledWith('analytics:dash:org-1:6');
  });

  it('sem Redis configurado não tenta cache (nem a conexão BullMQ)', async () => {
    redisState.configured = false;
    redisState.store.set('analytics:dash:org-1:6', JSON.stringify({ cached: true }));
    const service = stubbedService();
    const result = await service.dashboard('org-1', 6);
    expect(result).not.toEqual({ cached: true });
    expect(cacheConnectionMock.get).not.toHaveBeenCalled();
    expect(cacheConnectionMock.setex).not.toHaveBeenCalled();
  });

  it('organizationId com separador nunca vira chave de cache', async () => {
    redisState.store.set('analytics:dash:a:b:6', JSON.stringify({ cached: true }));
    const service = stubbedService();
    const result = await service.dashboard('a:b', 6);
    expect(result).not.toEqual({ cached: true });
    expect(cacheConnectionMock.get).not.toHaveBeenCalled();
    expect(cacheConnectionMock.setex).not.toHaveBeenCalled();
  });
});
