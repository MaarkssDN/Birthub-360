import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({
  prisma: {
    aILog: { findMany: vi.fn(), groupBy: vi.fn(), aggregate: vi.fn(), count: vi.fn() },
    $queryRaw: vi.fn(),
  },
}));

import { prisma } from '@/lib/prisma';
import { PrismaUsageRepository } from '@/features/billing/infra/PrismaUsageRepository';

const log = prisma.aILog as unknown as Record<string, ReturnType<typeof vi.fn>>;
const queryRaw = (prisma as unknown as Record<string, ReturnType<typeof vi.fn>>).$queryRaw;
const repo = new PrismaUsageRepository();
const SINCE = new Date('2026-01-01T00:00:00.000Z');

beforeEach(() => {
  vi.clearAllMocks();
  log.findMany.mockResolvedValue([]);
  log.groupBy.mockResolvedValue([]);
  log.aggregate.mockResolvedValue({ _sum: { cost: 0 } });
  log.count.mockResolvedValue(0);
  queryRaw.mockResolvedValue([]);
});

describe('PrismaUsageRepository — cópia fullwidth/invisível (FIX-CRM-RECEITA-31)', () => {
  it('tenant em variante consulta a forma limpa em todas as fontes', async () => {
    await repo.findLogsSince('ｏｒｇ-１\ufeff', SINCE);
    await repo.groupByModel('ｏｒｇ-１\u200b', SINCE);
    await repo.groupByPrompt('ｏｒｇ-１', SINCE);
    await repo.sumCostSince('ｏｒｇ-１', SINCE);
    await repo.groupByDay?.('ｏｒｇ-１', SINCE);

    for (const fn of [log.findMany, log.groupBy, log.aggregate]) {
      for (const call of fn.mock.calls) {
        expect(call[0].where.organizationId).toBe('org-1');
      }
    }
    expect(queryRaw).toHaveBeenCalled();
  });

  it('tenant só-invisível é erro visível sem consultar fantasma', async () => {
    await expect(repo.findLogsSince('\u200b\ufeff', SINCE)).rejects.toThrow();
    await expect(repo.groupByModel('\u200b', SINCE)).rejects.toThrow();
    await expect(repo.sumCostSince('\u200b', SINCE)).rejects.toThrow();
    expect(log.findMany).not.toHaveBeenCalled();
    expect(log.groupBy).not.toHaveBeenCalled();
    expect(log.aggregate).not.toHaveBeenCalled();
  });

  it('linha legada em variante sai limpa: modelo/prompt/dia e números textuais', async () => {
    log.groupBy
      .mockResolvedValueOnce([
        {
          model: 'ｇｐｔ-４\u200b',
          _sum: { tokens: '１００', cost: '０.５' },
          _avg: { latencyMs: '２００' },
          _count: { _all: '２' },
        },
      ])
      .mockResolvedValueOnce([
        { promptId: '\u200b', _sum: { tokens: 10, cost: 0.1 }, _count: { _all: 1 } },
      ]);
    queryRaw.mockResolvedValue([
      { day: '２０２６-０１-０２', tokens: '５０', cost: '０.２５', calls: '３' },
    ]);

    await expect(repo.groupByModel('org-1', SINCE)).resolves.toEqual([
      { model: 'gpt-4', tokens: 100, cost: 0.5, calls: 2, avgLatencyMs: 200 },
    ]);
    const prompts = await repo.groupByPrompt('org-1', SINCE);
    expect(prompts[0].promptId).toBeNull();
    await expect(repo.groupByDay?.('org-1', SINCE)).resolves.toEqual([
      { day: '2026-01-02', tokens: 50, cost: 0.25, calls: 3 },
    ]);
  });

  it('limite textual/inválido não vira take quebrado nem ilimitado', async () => {
    await repo.findLogsSince('org-1', SINCE, '１００' as unknown as number);
    expect(log.findMany.mock.calls[0][0].take).toBe(100);
    await repo.findLogsSince('org-1', SINCE, Number.NaN);
    expect(log.findMany.mock.calls[1][0].take).toBe(5_000);
    await repo.findLogsSince('org-1', SINCE, 999_999);
    expect(log.findMany.mock.calls[2][0].take).toBe(5_000);
  });
});
