import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Onda S1 (Sonar PR #567) — cobertura do worker de scan de drift Bitrix ↔ banco local.
 * BullMQ/Redis são mockados (sem conexão real); o corpo do scan (`runBitrixDriftScan`) é de
 * outro dono (59 Ruy) e é só stubado aqui. Falha do job NUNCA pode ser silenciosa (B-11):
 * o handler `failed` registra erro e, na última tentativa, grava dead-letter.
 */
const handlers: Record<string, (...args: unknown[]) => unknown> = {};
let processor: ((job: unknown) => Promise<unknown>) | undefined;
let workerOptions: Record<string, unknown> | undefined;
const upsertJobScheduler = vi.fn();

vi.mock('bullmq', () => ({
  Queue: class {
    upsertJobScheduler = upsertJobScheduler;
  },
  Worker: class {
    constructor(_name: string, proc: (job: unknown) => Promise<unknown>, opts: Record<string, unknown>) {
      processor = proc;
      workerOptions = opts;
    }
    on(event: string, fn: (...args: unknown[]) => unknown) {
      handlers[event] = fn;
    }
  },
}));

const loggerMock = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() };
vi.mock('@/lib/logger', () => ({ logger: loggerMock }));
const deadLetterMock = { isFinalAttempt: vi.fn(), recordDeadLetter: vi.fn() };
vi.mock('@/lib/queue/deadLetter.js', () => deadLetterMock);
vi.mock('@/lib/queue/metrics.js', () => ({ registerQueueForMetrics: vi.fn() }));
vi.mock('@/lib/queue/queueDefaults.js', () => ({ SCHEDULER_SCAN_DEFAULTS: {} }));
const redisMock: { connection: unknown } = { connection: {} };
vi.mock('@/lib/queue/redis.js', () => redisMock);
const scanMock = vi.fn();
vi.mock('../../service/driftScan.js', () => ({ runBitrixDriftScan: scanMock }));

const { createBitrixDriftScanWorker, scheduleBitrixDriftScanJob } = await import(
  '../bitrixDriftScan.worker.js'
);

beforeEach(() => {
  vi.clearAllMocks();
  redisMock.connection = {};
});

describe('bitrixDriftScan.worker', () => {
  it('cria worker com concurrency 1 e o processor delega ao scan', async () => {
    scanMock.mockResolvedValue({ scanned: 2 });
    createBitrixDriftScanWorker();
    expect(workerOptions?.concurrency).toBe(1);
    await expect(processor?.({ id: 'j1' })).resolves.toEqual({ scanned: 2 });
    expect(scanMock).toHaveBeenCalledTimes(1);
  });

  it('falha do scan propaga (job fica failed, não é engolida)', async () => {
    scanMock.mockRejectedValue(new Error('portal indisponivel'));
    createBitrixDriftScanWorker();
    await expect(processor?.({ id: 'j1' })).rejects.toThrow('portal indisponivel');
  });

  it('failed: loga erro e NÃO grava dead-letter fora da última tentativa', () => {
    createBitrixDriftScanWorker();
    deadLetterMock.isFinalAttempt.mockReturnValue(false);
    handlers.failed({ id: 'j1', attemptsMade: 1, opts: { attempts: 3 } }, new Error('x'));
    expect(loggerMock.error).toHaveBeenCalled();
    expect(deadLetterMock.recordDeadLetter).not.toHaveBeenCalled();
  });

  it('failed: na última tentativa grava dead-letter; sem job, só loga', () => {
    createBitrixDriftScanWorker();
    const err = new Error('definitivo');
    deadLetterMock.isFinalAttempt.mockReturnValue(true);
    handlers.failed(
      { id: 'j2', name: 'run-bitrix-drift-scan', attemptsMade: 3, opts: { attempts: 3 } },
      err,
    );
    expect(deadLetterMock.recordDeadLetter).toHaveBeenCalledWith({
      queue: 'bitrix-drift-scan',
      jobId: 'j2',
      jobName: 'run-bitrix-drift-scan',
      attemptsMade: 3,
      error: err,
    });
    deadLetterMock.recordDeadLetter.mockClear();
    handlers.failed(undefined, err);
    expect(deadLetterMock.recordDeadLetter).not.toHaveBeenCalled();
  });

  it('error: Redis offline vira warn, não exceção', () => {
    createBitrixDriftScanWorker();
    expect(() => handlers.error(new Error('ECONNREFUSED'))).not.toThrow();
    expect(loggerMock.warn).toHaveBeenCalled();
  });

  it('schedule: agenda o scan a cada 6h de forma idempotente', async () => {
    await scheduleBitrixDriftScanJob();
    expect(upsertJobScheduler).toHaveBeenCalledWith(
      'bitrix-drift-scan-6h',
      { pattern: '15 */6 * * *' },
      { name: 'run-bitrix-drift-scan', data: {} },
    );
  });

  it('schedule: sem conexão Redis não agenda nada', async () => {
    redisMock.connection = null;
    await scheduleBitrixDriftScanJob();
    expect(upsertJobScheduler).not.toHaveBeenCalled();
  });
});
