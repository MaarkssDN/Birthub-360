import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockEnv = { RETENTION_PURGE_ENABLED: false, RETENTION_PURGE_DRY_RUN: true };
const mockUpsertJobScheduler = vi.fn(async () => undefined);
const mockRecordDeadLetter = vi.fn();

vi.mock('@/config/env.js', () => ({ env: mockEnv }));
vi.mock('@/lib/queue/deadLetter.js', () => ({
  isFinalAttempt: (made: number, max?: number) => made >= (max ?? 1),
  recordDeadLetter: (...args: unknown[]) => mockRecordDeadLetter(...args),
}));
vi.mock('@/lib/queue/metrics.js', () => ({ registerQueueForMetrics: vi.fn() }));
vi.mock('@/lib/queue/redis.js', () => ({ connection: {} }));
vi.mock('@/shared/services/retentionPurge.service.js', () => ({
  executeRetentionPurge: vi.fn(),
}));
vi.mock('bullmq', () => ({
  Worker: class MockWorker {
    on() {
      return this;
    }
  },
  Queue: class MockQueue {
    upsertJobScheduler(...args: unknown[]) {
      return mockUpsertJobScheduler(...args);
    }
  },
}));

const { createRetentionPurgeWorker, runRetentionPurgeJob, scheduleRetentionPurgeJob } =
  await import('@/features/lgpd/jobs/retentionPurge.worker.js');

const okResult = {
  deletedAILogs: 3,
  deletedBitrixSyncLogs: 2,
  deletedExternalCrmSyncLogs: 1,
  batchesExecuted: 3,
  durationMs: 10,
  failures: [],
  dryRun: true,
  eligible: { aiLogs: 0, bitrixSyncLogs: 0, externalCrmSyncLogs: 0 },
  cutoffDates: { aiLog: new Date(), syncLog: new Date() },
};

beforeEach(() => {
  mockEnv.RETENTION_PURGE_ENABLED = false;
  mockUpsertJobScheduler.mockClear();
});

describe('retentionPurge.worker (FIX-RETENCAO-LGPD-20261215)', () => {
  it('kill switch desligado: não cria worker nem agenda job (nenhum expurgo real)', async () => {
    expect(createRetentionPurgeWorker()).toBeNull();
    await scheduleRetentionPurgeJob();
    expect(mockUpsertJobScheduler).not.toHaveBeenCalled();
  });

  it('kill switch ligado: cria worker e agenda ciclo diário 04:45', async () => {
    mockEnv.RETENTION_PURGE_ENABLED = true;
    expect(createRetentionPurgeWorker()).not.toBeNull();
    await scheduleRetentionPurgeJob();
    expect(mockUpsertJobScheduler).toHaveBeenCalledWith(
      'retention-purge-daily',
      { pattern: '45 4 * * *' },
      { name: 'retention-purge', data: {} },
    );
  });

  it('runRetentionPurgeJob retorna o resultado quando não há falhas', async () => {
    await expect(runRetentionPurgeJob(async () => okResult)).resolves.toBe(okResult);
  });

  it('runRetentionPurgeJob lança em falha parcial (retry/DLQ, nunca sucesso silencioso)', async () => {
    const failed = {
      ...okResult,
      failures: [{ table: 'AILog', organizationId: 'org-1' }],
    };
    await expect(runRetentionPurgeJob(async () => failed)).rejects.toThrow(
      'Retention purge concluído com 1 falha(s): AILog@org-1',
    );
  });
});
