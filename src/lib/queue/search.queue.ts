import { type Job, Queue, QueueEvents, Worker } from 'bullmq';
import { logger } from '../logger.js';
import { meili } from '../search/index.js';
import { isFinalAttempt, recordDeadLetter } from './deadLetter.js';
import { recordQueueJobCompleted, registerQueueForMetrics } from './metrics.js';
import { connection, queuesEnabled } from './redis.js';
import { TenantConcurrencyLimiter } from './tenantConcurrency.js';

export const SEARCH_QUEUE_NAME = 'search-indexing';

/**
 * QUEUE-001: indexação no Meilisearch é idempotente por natureza (`addDocuments`/`updateDocuments`
 * fazem upsert pelo id, `deleteDocuments` de um id já ausente é um no-op) — retry com backoff é
 * seguro aqui sem risco de duplicar efeito, diferente de uma ação que dispara algo externo uma vez
 * só. Sem isto, um blip do Meilisearch (reinício, timeout de rede) fazia um lead/empresa ficar
 * permanentemente fora do índice de busca até a próxima escrita naquele registro.
 */
export const searchQueue = queuesEnabled
  ? new Queue(SEARCH_QUEUE_NAME, {
      connection,
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: 'exponential', delay: 3_000 },
        removeOnComplete: { age: 6 * 60 * 60 },
        removeOnFail: { age: 7 * 24 * 60 * 60 },
      },
    })
  : null;
registerQueueForMetrics(SEARCH_QUEUE_NAME, searchQueue);
export const searchQueueEvents = queuesEnabled
  ? new QueueEvents(SEARCH_QUEUE_NAME, { connection })
  : null;

searchQueue?.on('error', (err) => logger.warn({ message: err.message }, 'searchQueue offline'));
searchQueueEvents?.on('error', (err) =>
  logger.warn({ message: err.message }, 'searchQueueEvents offline'),
);

searchQueueEvents?.on('completed', ({ jobId }) => {
  logger.debug({ jobId }, 'Job completed in search queue');
});

searchQueueEvents?.on('failed', ({ jobId, failedReason }) => {
  logger.error({ jobId, failedReason }, 'Job failed in search queue');
});

/** Organização única dos documentos do job de indexação, ou null se ausente/mista. */
function organizationIdFromSearchJob(jobData: unknown): string | null {
export function organizationIdFromSearchJob(jobData: unknown): string | null {
  const docs = (jobData as { data?: unknown } | null)?.data;
  if (!Array.isArray(docs) || docs.length === 0) return null;
  const orgs = new Set(
    docs
      .map((doc) =>
        doc && typeof doc === 'object'
          ? (doc as { organizationId?: unknown }).organizationId
          : undefined,
      )
      .filter((org): org is string => typeof org === 'string' && org.length > 0),
  );
  return orgs.size === 1 ? [...orgs][0] : null;
}

// Global 5 (antes: default 1 do BullMQ, gargalo de indexação), teto de 2 por tenant;
// jobs sem organização derivável caem no bucket 'system', também limitado.
const searchTenantLimiter = new TenantConcurrencyLimiter(2);

export const createSearchWorker = () => {
  const worker = new Worker(
    SEARCH_QUEUE_NAME,
    async (job: Job) =>
      searchTenantLimiter.run(organizationIdFromSearchJob(job.data) ?? 'system', async () => {
      logger.debug(
        { jobId: job.id, action: job.name, index: job.data.index },
        'Processing search indexing job',
      );
        logger.debug(
          { jobId: job.id, action: job.name, index: job.data.index },
          'Processing search indexing job',
        );

        try {
          const { index, action, data } = job.data;
          if (!index || !action || !data) {
            throw new Error('Missing required job data for search indexing');
          }

        return { success: true, processedAt: new Date().toISOString() };
      } catch (error: unknown) {
        logger.error({ err: error }, 'Error during search indexing');
        throw error;
      }
          if (action === 'add' || action === 'update') {
            if (action === 'add') {
              await meili.index(index).addDocuments(data);
            } else {
              await meili.index(index).updateDocuments(data);
            }
          } else if (action === 'delete') {
            await meili.index(index).deleteDocuments(data);
          }

          return { success: true, processedAt: new Date().toISOString() };
        } catch (error: unknown) {
          logger.error({ err: error }, 'Error during search indexing');
          throw error;
        }
      }),
    { connection, concurrency: 5 },
  );

  worker.on('error', (err) => {
    logger.error({ err }, 'Search Worker error');
  });

  worker.on('completed', () => recordQueueJobCompleted(SEARCH_QUEUE_NAME));

  worker.on('failed', (job, err) => {
    if (!job || !isFinalAttempt(job.attemptsMade, job.opts.attempts)) return;
    void recordDeadLetter({
      queue: SEARCH_QUEUE_NAME,
      jobId: job.id,
      jobName: job.name,
      // B2-15: deriva a organização dos documentos do job quando é única; sem
      // organização derivável (ex.: delete só com id), o registro cai em escopo
      // system e a DLQ guarda só metadados, sem payload de tenant.
      organizationId: organizationIdFromSearchJob(job.data),
      attemptsMade: job.attemptsMade,
      error: err,
      data: job.data,
    });
  });

  return worker;
};
