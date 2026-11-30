import { type ConnectionOptions, Queue, Worker } from 'bullmq';
import { logger } from '../../../../lib/logger.js';
import { isFinalAttempt, recordDeadLetter } from '../../../../lib/queue/deadLetter.js';
import { registerQueueForMetrics } from '../../../../lib/queue/metrics.js';
import { connection } from '../../../../lib/queue/redis.js';
import { SCHEDULER_SCAN_DEFAULTS } from '../../../../lib/queue/queueDefaults.js';
import { runBitrixDriftScan } from '../service/driftScan.js';

// ── Scan periódico de drift Bitrix ↔ banco local (handoff 100-para-59, ONDA-034) ────────────────
//
// Mesmo padrão de bitrixExtractionPurge.worker.ts: a fila e o agendamento são criados dentro de
// `scheduleBitrixDriftScanJob` (idempotente via upsertJobScheduler), e o corpo do job
// (`runBitrixDriftScan`, em service/driftScan.ts) é exportado à parte para ser testável sem
// Redis/BullMQ. Scan completo do portal é bem mais pesado que o tick incremental de syncRules
// (que só busca não-importados) — por isso a cadência é de 6 em 6 horas, não dos 15 minutos do
// bitrix-sync. Drift não é uma falha de sync: o relatório fica persistido em BitrixSyncLog e a
// série `bitrix_sync_drift_detected_total` (driftMonitor.ts) alimenta o alerta.

const BITRIX_DRIFT_SCAN_QUEUE_NAME = 'bitrix-drift-scan';

export function createBitrixDriftScanWorker() {
  const worker = new Worker(
    BITRIX_DRIFT_SCAN_QUEUE_NAME,
    async (_job) => runBitrixDriftScan(),
    {
      connection: connection as ConnectionOptions,
      concurrency: 1,
    },
  );

  worker.on('failed', (job, err) => {
    logger.error({ err, jobId: job?.id }, 'BitrixDriftScan worker job falhou');
    if (!job || !isFinalAttempt(job.attemptsMade, job.opts.attempts)) return;
    void recordDeadLetter({
      queue: BITRIX_DRIFT_SCAN_QUEUE_NAME,
      jobId: job.id,
      jobName: job.name,
      attemptsMade: job.attemptsMade,
      error: err,
    });
  });

  worker.on('error', (err) => {
    logger.warn(
      { message: err.message },
      'BitrixDriftScan worker error suppressed (Redis offline)',
    );
  });

  return worker;
}

export async function scheduleBitrixDriftScanJob() {
  if (!connection) return;
  const queue = new Queue(BITRIX_DRIFT_SCAN_QUEUE_NAME, {
    connection: connection as ConnectionOptions,
    defaultJobOptions: SCHEDULER_SCAN_DEFAULTS,
  });
  registerQueueForMetrics(BITRIX_DRIFT_SCAN_QUEUE_NAME, queue);
  // A cada 6 horas — scan completo do portal por conexão, pesado demais para cadência de minutos.
  // Idempotente pelo id abaixo (mesmo padrão de bitrixExtractionPurge/bitrixSync).
  await queue.upsertJobScheduler(
    'bitrix-drift-scan-6h',
    { pattern: '15 */6 * * *' },
    { name: 'run-bitrix-drift-scan', data: {} },
  );

  logger.info('BitrixDriftScan job scheduled (cron: 15 */6 * * *)');
}
