import { type ConnectionOptions, Queue, Worker } from 'bullmq';
import { env } from '../../../config/env.js';
import { logger } from '../../../lib/logger.js';
import { isFinalAttempt, recordDeadLetter } from '../../../lib/queue/deadLetter.js';
import { registerQueueForMetrics } from '../../../lib/queue/metrics.js';
import { connection } from '../../../lib/queue/redis.js';
import {
  executeRetentionPurge,
  type PurgeResult,
} from '../../../shared/services/retentionPurge.service.js';

export const RETENTION_PURGE_QUEUE_NAME = 'retention-purge-queue';

/**
 * Agendamento do expurgo de logs técnicos (AILog 90d, BitrixSyncLog e
 * ExternalCrmSyncLog 60d — prazos já vigentes em
 * `src/shared/services/retentionPurge.service.ts` e documentados em
 * `docs/lgpd/MATRIZ_RETENCAO.md` §1).
 *
 * Antes deste worker, `executeRetentionPurge` não tinha nenhum caller de
 * produção: os prazos eram letra morta (AUDIT-RETENCAO-20261215 /
 * FIX-RETENCAO-LGPD-20261215).
 *
 * Kill switch: `RETENTION_PURGE_ENABLED` nasce `false`. Sem opt-in explícito
 * o worker nem é criado e nenhum job é agendado — nenhum expurgo real roda
 * por efeito colateral de deploy. Ligar a flag é a decisão operacional que
 * ativa o ciclo diário; os prazos em si não mudam aqui.
 */
export async function runRetentionPurgeJob(
  purge: () => Promise<PurgeResult> = () =>
    executeRetentionPurge({ dryRun: env.RETENTION_PURGE_DRY_RUN }),
): Promise<PurgeResult> {
  const result = await purge();
  if (result.failures.length > 0) {
    // Falha parcial precisa ser visível para o BullMQ (retry/DLQ), nunca um
    // "concluído com sucesso" silencioso: as tabelas/tenants que falharam
    // continuam acima do prazo até o próximo ciclo bem-sucedido.
    throw new Error(
      `Retention purge concluído com ${result.failures.length} falha(s): ` +
        result.failures.map((f) => `${f.table}@${f.organizationId ?? 'all'}`).join(', '),
    );
  }
  logger.info(
    {
      deletedAILogs: result.deletedAILogs,
      deletedBitrixSyncLogs: result.deletedBitrixSyncLogs,
      deletedExternalCrmSyncLogs: result.deletedExternalCrmSyncLogs,
      batchesExecuted: result.batchesExecuted,
      durationMs: result.durationMs,
      dryRun: result.dryRun,
      eligible: result.eligible,
    },
    'Retention purge diário concluído',
  );
  return result;
}

export function createRetentionPurgeWorker() {
  if (!env.RETENTION_PURGE_ENABLED) return null;
  const worker = new Worker(RETENTION_PURGE_QUEUE_NAME, async (_job) => runRetentionPurgeJob(), {
    connection: connection as ConnectionOptions,
  });

  worker.on('failed', (job, err) => {
    logger.error({ err, jobId: job?.id }, 'Retention purge worker job falhou');
    if (!job || !isFinalAttempt(job.attemptsMade, job.opts.attempts)) return;
    void recordDeadLetter({
      queue: RETENTION_PURGE_QUEUE_NAME,
      jobId: job.id,
      jobName: job.name,
      attemptsMade: job.attemptsMade,
      error: err,
    });
  });

  worker.on('error', (err) => {
    logger.warn({ message: err.message }, 'RetentionPurge worker error suppressed (Redis offline)');
  });

  return worker;
}

export async function scheduleRetentionPurgeJob() {
  if (!connection || !env.RETENTION_PURGE_ENABLED) return;
  const queue = new Queue(RETENTION_PURGE_QUEUE_NAME, {
    connection: connection as ConnectionOptions,
  });
  registerQueueForMetrics(RETENTION_PURGE_QUEUE_NAME, queue);
  // 04:45 — depois dos sweeps de anonimização (03:00/04:15), janela própria
  // para o DELETE em lote dos logs não disputar com eles.
  await queue.upsertJobScheduler(
    'retention-purge-daily',
    { pattern: '45 4 * * *' },
    { name: 'retention-purge', data: {} },
  );
}
