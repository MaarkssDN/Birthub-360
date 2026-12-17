import { afterEach, describe, expect, it, vi } from 'vitest';

const recordDeadLetter = vi.fn().mockResolvedValue(undefined);
const handlers = new Map<string, (job: unknown, err: Error) => void>();

vi.mock('bullmq', () => {
  class MockQueue {
    on() {
      /* no-op */
    }
    upsertJobScheduler() {
      return Promise.resolve(undefined);
    }
  }
  class MockWorker {
    on(event: string, handler: (job: unknown, err: Error) => void) {
      handlers.set(event, handler);
    }
  }
  return { Queue: MockQueue, Worker: MockWorker };
});

vi.mock('pg', () => ({ Pool: class {} }));
vi.mock('../../../../src/config/env.js', () => ({ env: { DATABASE_URL: '' } }));
vi.mock('../../../../src/lib/ai/checkpointer.js', () => ({
  checkpointer: { deleteThread: vi.fn() },
}));
vi.mock('../../../../src/lib/logger.js', () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));
vi.mock('../../../../src/lib/queue/redis.js', () => ({
  connection: {},
  queuesEnabled: true,
}));
vi.mock('../../../../src/lib/queue/deadLetter.js', () => ({
  recordDeadLetter: (...args: unknown[]) => recordDeadLetter(...args),
  isFinalAttempt: (attemptsMade: number, attempts: number | undefined) =>
    attemptsMade >= (attempts ?? 1),
}));

const { createCheckpointerPruneWorker, CHECKPOINTER_PRUNE_QUEUE_NAME } =
  await import('../../../../src/lib/queue/checkpointerPrune.worker');

afterEach(() => {
  vi.clearAllMocks();
  handlers.clear();
});

describe('checkpointerPrune worker — DLQ na falha final (B2-16)', () => {
  it('registra dead-letter quando o job falha na tentativa final', () => {
    createCheckpointerPruneWorker();
    const failed = handlers.get('failed');
    expect(failed).toBeTypeOf('function');

    const err = new Error('prune boom');
    failed?.(
      { id: 'job-1', name: 'run-checkpointer-prune', attemptsMade: 1, opts: { attempts: 1 }, data: {} },
      err,
    );

    expect(recordDeadLetter).toHaveBeenCalledTimes(1);
    expect(recordDeadLetter).toHaveBeenCalledWith(
      expect.objectContaining({
        queue: CHECKPOINTER_PRUNE_QUEUE_NAME,
        jobId: 'job-1',
        jobName: 'run-checkpointer-prune',
        organizationId: null,
        attemptsMade: 1,
        error: err,
      }),
    );
  });

  it('não registra dead-letter antes da tentativa final nem sem job', () => {
    createCheckpointerPruneWorker();
    const failed = handlers.get('failed');

    failed?.(
      { id: 'job-2', name: 'run-checkpointer-prune', attemptsMade: 1, opts: { attempts: 3 }, data: {} },
      new Error('transient'),
    );
    failed?.(undefined, new Error('no job'));

    expect(recordDeadLetter).not.toHaveBeenCalled();
  });
});
