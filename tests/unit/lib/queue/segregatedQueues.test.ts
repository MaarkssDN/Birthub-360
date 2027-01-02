import { beforeEach, describe, expect, it, vi } from 'vitest';

const addCalls: Array<{ name: string; opts: Record<string, unknown> }> = [];

vi.mock('bullmq', () => {
  class MockQueue {
    on() {}
    async add(name: string, _data: unknown, opts: Record<string, unknown> = {}) {
      addCalls.push({ name, opts });
      return { id: (opts.jobId as string | undefined) ?? `auto-${addCalls.length}` };
    }
  }
  return { Queue: MockQueue };
});

vi.mock('../../../../src/lib/logger.js', () => ({
  logger: { debug: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

vi.mock('../../../../src/lib/queue/metrics.js', () => ({
  registerQueueForMetrics: vi.fn(),
}));

vi.mock('../../../../src/lib/queue/redis.js', () => ({
  connection: {},
  queuesEnabled: true,
}));

const {
  BATCH_REPORTS_QUEUE_NAME,
  CRITICAL_MAIL_QUEUE_NAME,
  enqueueBatchReport,
  enqueueCriticalMail,
} = await import('../../../../src/lib/queue/segregatedQueues.js');

describe('Agente 23 (Pina) - Segregação de Filas BullMQ', () => {
  beforeEach(() => {
    addCalls.length = 0;
  });

  it('deve possuir nomes de filas distintos e segregados', () => {
    expect(CRITICAL_MAIL_QUEUE_NAME).toBe('critical-mail');
    expect(BATCH_REPORTS_QUEUE_NAME).toBe('batch-reports');
    expect(CRITICAL_MAIL_QUEUE_NAME).not.toBe(BATCH_REPORTS_QUEUE_NAME);
  });

  it('com idempotencyKey usa jobId determinístico org+chave nas duas filas', async () => {
    const mail = await enqueueCriticalMail({
      organizationId: 'org-test',
      to: 'user@example.com',
      subject: 'Redefinição de Senha',
      template: 'password-reset',
      payload: { token: 'abc-123' },
      idempotencyKey: 'reset-user-42-20270101',
    });
    const report = await enqueueBatchReport({
      organizationId: 'org-test',
      reportType: 'csv-leads-export',
      requestedByUserId: 'usr-admin',
      parameters: { startDate: '2026-01-01' },
      idempotencyKey: 'export-20270101',
    });
    expect(mail).toBe('critical-mail:org-test:reset-user-42-20270101');
    expect(report).toBe('batch-reports:org-test:export-20270101');
    expect(addCalls.map((c) => c.opts.jobId)).toEqual([mail, report]);
  });

  it('sem idempotencyKey mantém comportamento anterior, sem jobId', async () => {
    await enqueueCriticalMail({
      organizationId: 'org-test',
      to: 'user@example.com',
      subject: 'Redefinição de Senha',
      template: 'password-reset',
      payload: { token: 'abc-123' },
    });
    await enqueueBatchReport({
      organizationId: 'org-test',
      reportType: 'csv-leads-export',
      requestedByUserId: 'usr-admin',
      parameters: { startDate: '2026-01-01' },
    });
    expect(addCalls).toHaveLength(2);
    expect(addCalls.every((c) => !('jobId' in c.opts))).toBe(true);
  });

  it('rejeita segmento com separador, que colidiria operações distintas', async () => {
    await expect(
      enqueueCriticalMail({
        organizationId: 'org:test',
        to: 'user@example.com',
        subject: 'Reset',
        template: 'password-reset',
        payload: {},
        idempotencyKey: 'reset-1',
      }),
    ).rejects.toThrow(/charset/);
    await expect(
      enqueueBatchReport({
        organizationId: 'org-test',
        reportType: 'csv',
        requestedByUserId: 'usr-admin',
        parameters: {},
        idempotencyKey: 'relatorio:2027-01-01',
      }),
    ).rejects.toThrow(/charset/);
    expect(addCalls).toHaveLength(0);
  });
});
