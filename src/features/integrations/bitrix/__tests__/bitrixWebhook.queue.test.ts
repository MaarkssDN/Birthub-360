import { beforeEach, describe, expect, it, vi } from 'vitest';

// ONDA-021 T03 — prova do contrato da fila 'bitrix-webhook-inbound' sem Redis real:
// dedup por jobId (fingerprint da entrega), DLQ na tentativa final, métrica de concluído e
// o worker delegando ao processor canônico. O fluxo HTTP→enqueue→processQueuedWebhookEvent já
// é coberto ponta a ponta em bitrix.webhook.test.ts.

const { queueInstances, workerInstances, handlers, recordDeadLetterMock, recordCompletedMock, registerMetricsMock } =
  vi.hoisted(() => {
    const queueInstances: Array<{ add: ReturnType<typeof vi.fn> }> = [];
    const workerInstances: unknown[] = [];
    const handlers = new Map<string, Array<(...args: unknown[]) => void>>();
    return {
      queueInstances,
      workerInstances,
      handlers,
      recordDeadLetterMock: vi.fn().mockResolvedValue(undefined),
      recordCompletedMock: vi.fn(),
      registerMetricsMock: vi.fn(),
    };
  });

vi.mock('bullmq', () => ({
  Queue: class {
    add = vi.fn().mockResolvedValue({ id: 'job-1' });
    on = vi.fn().mockReturnThis();
    constructor() {
      queueInstances.push(this as never);
    }
  },
  Worker: class {
    processor: unknown;
    constructor(_name: string, processor: unknown) {
      this.processor = processor;
      workerInstances.push(this as never);
    }
    on(event: string, cb: (...args: unknown[]) => void) {
      const list = (handlers.get(event) ?? []) as Array<(...args: unknown[]) => void>;
      list.push(cb);
      handlers.set(event, list);
      return this;
    }
    emit(event: string, ...args: unknown[]) {
      for (const cb of (handlers.get(event) ?? []) as Array<(...args: unknown[]) => void>)
        cb(...args);
    }
  },
}));

vi.mock('../../../../lib/queue/redis.js', () => ({
  connection: {},
  queuesEnabled: true,
}));

vi.mock('../../../../lib/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

vi.mock('../../../../lib/queue/deadLetter.js', () => ({
  isFinalAttempt: (made: number, configured?: number) => made >= (configured ?? 1),
  recordDeadLetter: recordDeadLetterMock,
}));

vi.mock('../../../../lib/queue/metrics.js', () => ({
  recordQueueJobCompleted: recordCompletedMock,
  registerQueueForMetrics: registerMetricsMock,
}));

// O módulo cria o `Queue` e chama `registerQueueForMetrics` em tempo de import (singleton).
// `vi.resetModules()` + import dinâmico em beforeEach garante que cada teste observe um boot
// limpo do módulo — sem isso as instâncias/registrations do import inicial já teriam sido
// apagadas pelos clears.
let mod: typeof import('../bitrixWebhook.queue.js');

beforeEach(async () => {
  vi.clearAllMocks();
  vi.resetModules();
  queueInstances.length = 0;
  workerInstances.length = 0;
  handlers.clear();
  mod = await import('../bitrixWebhook.queue.js');
});

const jobData = {
  organizationId: 'org-1',
  connectionId: 'conn-1',
  eventType: 'ONCRMLEADUPDATE',
  bitrixRecordId: '123',
  deliveryFingerprint: 'fp-abc',
};

describe('bitrix-webhook-inbound — contrato da fila (ONDA-021 T01/T03)', () => {
  it('enqueue usa jobId = fingerprint da entrega → reentrega idêntica do Bitrix não duplica o job', async () => {
    const enqueued = await mod.enqueueBitrixWebhookEvent(jobData);
    expect(enqueued).toBe(true);

    expect(queueInstances).toHaveLength(1);
    expect(queueInstances[0].add).toHaveBeenCalledWith(
      'process-event',
      jobData,
      expect.objectContaining({ jobId: 'bitrix-webhook-fp-abc' }),
    );
  });

  it('registra a fila para métricas de profundidade no boot do módulo', () => {
    expect(registerMetricsMock).toHaveBeenCalledWith(
      mod.BITRIX_WEBHOOK_QUEUE_NAME,
      expect.anything(),
    );
  });

  it('worker delega o job ao processor canônico e emite métrica de concluído', async () => {
    const processor = vi.fn().mockResolvedValue(undefined);
    mod.createBitrixWebhookWorker(processor);

    expect(workerInstances).toHaveLength(1);
    const worker = workerInstances[0] as unknown as { emit: (e: string, ...a: unknown[]) => void };

    // Simula BullMQ entregando um job: o processor interno chama nosso callback com job.data.
    const internalProcessor = (
      workerInstances[0] as unknown as { processor: (job: { data: unknown }) => Promise<void> }
    ).processor;
    await internalProcessor({ data: jobData });
    expect(processor).toHaveBeenCalledWith(jobData);

    worker.emit('completed', { id: 'job-1' });
    expect(recordCompletedMock).toHaveBeenCalledWith(mod.BITRIX_WEBHOOK_QUEUE_NAME);
  });

  it('falha na tentativa FINAL grava dead-letter com tenant e payload sanitizável', async () => {
    mod.createBitrixWebhookWorker(vi.fn());
    const worker = workerInstances[0] as unknown as { emit: (e: string, ...a: unknown[]) => void };

    worker.emit(
      'failed',
      { id: 'job-9', name: 'process-event', attemptsMade: 5, opts: { attempts: 5 }, data: jobData },
      new Error('Bitrix24 timeout'),
    );

    expect(recordDeadLetterMock).toHaveBeenCalledWith(
      expect.objectContaining({
        queue: mod.BITRIX_WEBHOOK_QUEUE_NAME,
        jobId: 'job-9',
        organizationId: 'org-1',
        attemptsMade: 5,
      }),
    );
  });

  it('falha ANTES da última tentativa NÃO grava dead-letter (retry ainda pendente)', async () => {
    mod.createBitrixWebhookWorker(vi.fn());
    const worker = workerInstances[0] as unknown as { emit: (e: string, ...a: unknown[]) => void };

    worker.emit(
      'failed',
      { id: 'job-9', name: 'process-event', attemptsMade: 2, opts: { attempts: 5 }, data: jobData },
      new Error('transitório'),
    );

    expect(recordDeadLetterMock).not.toHaveBeenCalled();
  });
});
