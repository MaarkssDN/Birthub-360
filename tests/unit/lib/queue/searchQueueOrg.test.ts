import { describe, expect, it, vi } from 'vitest';

vi.mock('bullmq', () => ({
  Queue: class {
    on() {}
  },
  QueueEvents: class {
    on() {}
  },
  Worker: class {
    on() {}
  },
}));
vi.mock('../../../../src/lib/logger.js', () => ({
  logger: { debug: vi.fn(), error: vi.fn(), warn: vi.fn() },
}));
vi.mock('../../../../src/lib/search/index.js', () => ({ meili: { index: vi.fn() } }));
vi.mock('../../../../src/lib/queue/metrics.js', () => ({
  recordQueueJobCompleted: vi.fn(),
  registerQueueForMetrics: vi.fn(),
}));
vi.mock('../../../../src/lib/queue/redis.js', () => ({
  connection: {},
  queuesEnabled: false,
}));
vi.mock('../../../../src/lib/prisma.js', () => ({
  prisma: { auditLog: { create: vi.fn() } },
}));

const { organizationIdFromSearchJob } = await import(
  '../../../../src/lib/queue/search.queue.js'
);

describe('organizationIdFromSearchJob (B2-15)', () => {
  it('retorna a organização única dos documentos', () => {
    expect(
      organizationIdFromSearchJob({
        data: [{ organizationId: 'org-1' }, { organizationId: 'org-1' }],
      }),
    ).toBe('org-1');
  });

  it('organizações mistas retornam null (escopo system)', () => {
    expect(
      organizationIdFromSearchJob({
        data: [{ organizationId: 'org-1' }, { organizationId: 'org-2' }],
      }),
    ).toBeNull();
  });

  it('sem documentos ou payload inválido retorna null', () => {
    expect(organizationIdFromSearchJob(null)).toBeNull();
    expect(organizationIdFromSearchJob({})).toBeNull();
    expect(organizationIdFromSearchJob({ data: [] })).toBeNull();
    expect(organizationIdFromSearchJob({ data: ['id-1'] })).toBeNull();
    expect(organizationIdFromSearchJob({ data: [{ organizationId: '' }] })).toBeNull();
    expect(organizationIdFromSearchJob({ data: [null, 42] })).toBeNull();
  });
});
