import { describe, expect, it, vi } from 'vitest';

// Mocks de import: o módulo cria Queue/QueueEvents na carga quando as filas
// estão habilitadas; aqui só a derivação de organização interessa (B1).
vi.mock('bullmq', () => {
  class MockQueue {
    on() {}
  }
  class MockQueueEvents {
    on() {}
  }
  class MockWorker {
    on() {}
  }
  return { Queue: MockQueue, QueueEvents: MockQueueEvents, Worker: MockWorker };
});

vi.mock('../../../../src/lib/logger.js', () => ({
  logger: { debug: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

vi.mock('../../../../src/lib/search/index.js', () => ({
  meili: { index: vi.fn() },
}));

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

const { assertSearchJobData, organizationIdFromSearchJob } = await import(
  '../../../../src/lib/queue/search.queue.js'
);

describe('organizationIdFromSearchJob (B1 — fail-closed)', () => {
  it('retorna a organização quando todos os documentos são dela', () => {
    expect(
      organizationIdFromSearchJob({
        data: [
          { id: '1', organizationId: 'org-a' },
          { id: '2', organizationId: 'org-a' },
        ],
      }),
    ).toBe('org-a');
  });

  it('lote misto com/sem organização cai para null (escopo system), sem atribuir à org restante', () => {
    expect(
      organizationIdFromSearchJob({
        data: [{ id: '1', organizationId: 'org-a' }, { id: '2' }],
      }),
    ).toBeNull();
    expect(
      organizationIdFromSearchJob({
        data: [{ id: '1' }, { id: '2', organizationId: 'org-a' }],
      }),
    ).toBeNull();
  });

  it('organização só com espaços cai para null', () => {
    expect(organizationIdFromSearchJob({ data: [{ id: '1', organizationId: '   ' }] })).toBeNull();
    expect(
      organizationIdFromSearchJob({
        data: [
          { id: '1', organizationId: 'org-a' },
          { id: '2', organizationId: '  ' },
        ],
      }),
    ).toBeNull();
  });

  it('delete só com ids (sem documentos) cai para null', () => {
    expect(organizationIdFromSearchJob({ data: ['id-1', 'id-2'] })).toBeNull();
  });

  it('organizações divergentes ou documento não-objeto caem para null', () => {
    expect(
      organizationIdFromSearchJob({
        data: [
          { id: '1', organizationId: 'org-a' },
          { id: '2', organizationId: 'org-b' },
        ],
      }),
    ).toBeNull();
    expect(
      organizationIdFromSearchJob({ data: [{ id: '1', organizationId: 'org-a' }, null] }),
    ).toBeNull();
  });

  it('normaliza espaços ao redor da organização', () => {
    expect(
      organizationIdFromSearchJob({
        data: [
          { id: '1', organizationId: ' org-a ' },
          { id: '2', organizationId: 'org-a' },
        ],
      }),
    ).toBe('org-a');
  });

  it('payload ausente/vazio cai para null', () => {
    expect(organizationIdFromSearchJob(null)).toBeNull();
    expect(organizationIdFromSearchJob({})).toBeNull();
    expect(organizationIdFromSearchJob({ data: [] })).toBeNull();
  });
});

describe('assertSearchJobData — action desconhecida nunca é sucesso silencioso', () => {
  it('aceita add/update/delete com índice e data', () => {
    for (const action of ['add', 'update', 'delete']) {
      expect(assertSearchJobData({ index: 'leads', action, data: [{ id: '1' }] })).toEqual({
        index: 'leads',
        action,
        data: [{ id: '1' }],
      });
    }
  });

  it('action desconhecida/ausente lança (retry/DLQ)', () => {
    expect(() => assertSearchJobData({ index: 'leads', action: 'upsert', data: [{}] })).toThrow(
      'Unknown search indexing action: upsert',
    );
    expect(() => assertSearchJobData({ index: 'leads', data: [{}] })).toThrow(
      'Unknown search indexing action',
    );
    expect(() => assertSearchJobData({ index: 'leads', action: 'ADD', data: [{}] })).toThrow(
      'Unknown search indexing action: ADD',
    );
  });

  it('índice vazio/não-string, data ausente ou payload nulo lança', () => {
    expect(() => assertSearchJobData({ index: '  ', action: 'add', data: [{}] })).toThrow(
      'Missing required job data',
    );
    expect(() => assertSearchJobData({ index: 42, action: 'add', data: [{}] })).toThrow(
      'Missing required job data',
    );
    expect(() => assertSearchJobData({ index: 'leads', action: 'add' })).toThrow(
      'Missing required job data',
    );
    expect(() => assertSearchJobData(null)).toThrow('Missing required job data');
  });
});
