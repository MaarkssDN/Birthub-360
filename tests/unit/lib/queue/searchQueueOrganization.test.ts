import { describe, expect, it, vi } from 'vitest';

// Isola o módulo das dependências de runtime (Redis/BullMQ/Meilisearch):
// o alvo é só a derivação de organização do job (B2-15, escopo da DLQ).
vi.mock('bullmq', () => ({
  Queue: class {},
  QueueEvents: class {},
  Worker: class {},
}));
vi.mock('../../../../src/lib/logger.js', () => ({
  logger: { debug: vi.fn(), error: vi.fn(), warn: vi.fn() },
}));
vi.mock('../../../../src/lib/search/index.js', () => ({ meili: { index: vi.fn() } }));
vi.mock('../../../../src/lib/queue/deadLetter.js', () => ({
  isFinalAttempt: vi.fn(),
  recordDeadLetter: vi.fn(),
}));
vi.mock('../../../../src/lib/queue/metrics.js', () => ({
  recordQueueJobCompleted: vi.fn(),
  registerQueueForMetrics: vi.fn(),
}));
vi.mock('../../../../src/lib/queue/redis.js', () => ({
  connection: {},
  queuesEnabled: false,
}));

const { organizationIdFromSearchJob } =
  await import('../../../../src/lib/queue/search.queue.js');

describe('organizationIdFromSearchJob (B2-15)', () => {
  it('retorna a organização quando todos os documentos são do mesmo tenant', () => {
    expect(
      organizationIdFromSearchJob({
        data: [
          { id: 'lead-1', organizationId: 'org-1' },
          { id: 'lead-2', organizationId: 'org-1' },
        ],
      }),
    ).toBe('org-1');
  });

  it('retorna null para job misto de tenants (DLQ cai em escopo system)', () => {
    expect(
      organizationIdFromSearchJob({
        data: [
          { id: 'lead-1', organizationId: 'org-1' },
          { id: 'lead-2', organizationId: 'org-2' },
        ],
      }),
    ).toBeNull();
  });

  it('retorna null sem documentos ou sem organização derivável (ex.: delete só com id)', () => {
    expect(organizationIdFromSearchJob({ data: [] })).toBeNull();
    expect(organizationIdFromSearchJob({ data: ['lead-1'] })).toBeNull();
    expect(organizationIdFromSearchJob({ data: [{ id: 'lead-1' }] })).toBeNull();
    expect(organizationIdFromSearchJob({ data: [{ organizationId: '' }] })).toBeNull();
    expect(organizationIdFromSearchJob({})).toBeNull();
    expect(organizationIdFromSearchJob(null)).toBeNull();
    expect(organizationIdFromSearchJob(undefined)).toBeNull();
  });

  it('retorna null quando algum documento não declara organização (fail-closed)', () => {
    // Documento sem org no payload de um tenant derivado vazaria num scan
    // tenant-scoped; ambiguidade cai em escopo system, só metadados.
    expect(
      organizationIdFromSearchJob({
        data: [{ id: 'lead-1' }, null, { id: 'lead-2', organizationId: 'org-9' }],
      }),
    ).toBeNull();
    expect(
      organizationIdFromSearchJob({ data: [{ id: 'lead-1', organizationId: '  ' }] }),
    ).toBeNull();
    expect(
      organizationIdFromSearchJob({
        data: [
          { id: 'lead-1', organizationId: 'org-9' },
          { id: 'lead-2', organizationId: '' },
        ],
      }),
    ).toBeNull();
    expect(
      organizationIdFromSearchJob({
        data: [{ id: 'lead-1', organizationId: 'org-9' }, { id: 'lead-2', organizationId: 9 }],
      }),
    ).toBeNull();
    expect(
      organizationIdFromSearchJob({
        data: [{ id: 'lead-1', organizationId: 'org-9' }, 'lead-2'],
      }),
    ).toBeNull();
  });
});
