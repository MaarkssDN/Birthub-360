import { beforeEach, describe, expect, it, vi } from 'vitest';

const contactGroupBy = vi.fn();
const organizationFindMany = vi.fn();

vi.mock('bullmq', () => ({ Queue: vi.fn(), Worker: vi.fn() }));
vi.mock('../../../../lib/prisma.js', () => ({
  prisma: {
    organization: { findMany: (...args: unknown[]) => organizationFindMany(...args) },
    contact: { groupBy: (...args: unknown[]) => contactGroupBy(...args) },
  },
}));
vi.mock('../../../../lib/logger.js', () => ({
  logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn() },
}));
vi.mock('../../../../lib/queue/deadLetter.js', () => ({
  isFinalAttempt: vi.fn(() => false),
  recordDeadLetter: vi.fn(),
}));
vi.mock('../../../../lib/queue/metrics.js', () => ({ registerQueueForMetrics: vi.fn() }));
vi.mock('../../../../lib/queue/redis.js', () => ({ connection: {} }));

const { runDeduplicationJob } = await import('../deduplication.worker.js');

describe('FIX-CODIGO-10-20261215 — varredura semanal de duplicatas', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    organizationFindMany.mockResolvedValue([{ id: 'org-1' }]);
    contactGroupBy.mockResolvedValue([]);
  });

  it('agrupa só contatos vivos com índice presente, por organização', async () => {
    contactGroupBy
      .mockResolvedValueOnce([{ emailIndex: 'idx-1' }])
      .mockResolvedValueOnce([{ phoneIndex: 'idx-2' }, { phoneIndex: 'idx-3' }]);

    const results = await runDeduplicationJob();

    expect(contactGroupBy).toHaveBeenCalledWith({
      by: ['emailIndex'],
      where: { organizationId: 'org-1', deletedAt: null, emailIndex: { not: null } },
      having: { emailIndex: { _count: { gt: 1 } } },
    });
    expect(contactGroupBy).toHaveBeenCalledWith({
      by: ['phoneIndex'],
      where: { organizationId: 'org-1', deletedAt: null, phoneIndex: { not: null } },
      having: { phoneIndex: { _count: { gt: 1 } } },
    });
    expect(results).toEqual([
      { organizationId: 'org-1', duplicatesByEmail: 1, duplicatesByPhone: 2 },
    ]);
  });
});
