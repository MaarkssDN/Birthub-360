import { beforeEach, describe, expect, it, vi } from 'vitest';

const organizationFindMany = vi.fn();
const companyFindMany = vi.fn();
vi.mock('../../../../../src/lib/prisma.js', () => ({
  prisma: {
    organization: { findMany: (...a: unknown[]) => organizationFindMany(...a) },
    company: { findMany: (...a: unknown[]) => companyFindMany(...a) },
  },
}));
vi.mock('bullmq', () => {
  class MockQueue {
    on() {}
  }
  class MockWorker {
    on() {}
  }
  return { Queue: MockQueue, Worker: MockWorker };
});
vi.mock('../../../../../src/lib/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock('../../../../../src/lib/queue/redis.js', () => ({ connection: {} }));
vi.mock('../../../../../src/lib/queue/metrics.js', () => ({ registerQueueForMetrics: vi.fn() }));
vi.mock('../../../../../src/lib/queue/deadLetter.js', () => ({
  isFinalAttempt: vi.fn(),
  recordDeadLetter: vi.fn(),
}));

const { scanAndGenerateAccountInsights } =
  await import('../../../../../src/features/market-intelligence/jobs/accountIntelligenceInsights.worker.js');

beforeEach(() => {
  vi.clearAllMocks();
  organizationFindMany.mockResolvedValue([{ id: 'org-1' }, { id: 'org-2' }]);
  companyFindMany.mockResolvedValue([]);
});

describe('scanAndGenerateAccountInsights — isolamento por organização', () => {
  it('falha ao listar contas de uma organização não aborta as demais e filtra tenant explícito', async () => {
    companyFindMany.mockRejectedValueOnce(new Error('db fora'));

    const result = await scanAndGenerateAccountInsights();

    expect(result).toEqual({ processed: 0, errors: 1 });
    expect(companyFindMany.mock.calls[0][0].where.organizationId).toBe('org-1');
    expect(companyFindMany.mock.calls.length).toBeGreaterThan(1);
  });

  it('falha de todas as organizações é falha do job, nunca sucesso com processed 0', async () => {
    companyFindMany.mockRejectedValue(new Error('db fora'));

    await expect(scanAndGenerateAccountInsights()).rejects.toThrow('db fora');
  });
});
