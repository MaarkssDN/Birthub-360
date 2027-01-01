import { type Job, Queue, QueueEvents, Worker } from 'bullmq';
import { logger } from '../logger.js';
import { meili } from '../search/index.js';
import { isFinalAttempt, recordDeadLetter } from './deadLetter.js';
import { recordQueueJobCompleted, registerQueueForMetrics } from './metrics.js';
import { connection, queuesEnabled } from './redis.js';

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

/**
 * Organização única dos documentos do job de indexação, ou null (escopo system).
 *
 * Fail-closed (B1): só retorna organização se TODOS os documentos forem objetos
 * com o mesmo `organizationId` não-vazio após trim. Qualquer documento sem
 * organização, não-objeto ou de organização divergente derruba o lote inteiro
 * para escopo system (só metadados na DLQ) — filtrar os sem organização e
 * atribuir o payload inteiro à única org restante vazaria documento de outro
 * tenant como se fosse dela.
 */
export function organizationIdFromSearchJob(jobData: unknown): string | null {
  const docs = (jobData as { data?: unknown } | null)?.data;
  if (!Array.isArray(docs) || docs.length === 0) return null;
  let organizationId: string | null = null;
  for (const doc of docs) {
    if (!doc || typeof doc !== 'object') return null;
    const raw = (doc as { organizationId?: unknown }).organizationId;
    if (typeof raw !== 'string' || raw.trim().length === 0) return null;
    const trimmed = raw.trim();
    if (organizationId === null) {
      organizationId = trimmed;
    } else if (organizationId !== trimmed) {
      return null;
    }
  }
  return organizationId;
}

export type SearchIndexingAction = 'add' | 'update' | 'delete';

const SEARCH_INDEXING_ACTIONS: ReadonlySet<string> = new Set(['add', 'update', 'delete']);

/**
 * Valida o payload antes de tocar o Meilisearch. Action fora do conjunto conhecido
 * NÃO pode cair em sucesso silencioso: sem throw não há retry nem DLQ e o registro
 * fica fora do índice sem nenhum sinal. Índice vazio/não-string idem.
 */
export function assertSearchJobData(jobData: unknown): {
  index: string;
  action: SearchIndexingAction;
  data: unknown;
} {
  const { index, action, data } = (jobData ?? {}) as {
    index?: unknown;
    action?: unknown;
    data?: unknown;
  };
  if (typeof index !== 'string' || index.trim() === '' || !data) {
    throw new Error('Missing required job data for search indexing');
  }
  if (typeof action !== 'string' || !SEARCH_INDEXING_ACTIONS.has(action)) {
    throw new Error(`Unknown search indexing action: ${String(action)}`);
  }
  return { index, action: action as SearchIndexingAction, data };
}

export const createSearchWorker = () => {
  const worker = new Worker(
    SEARCH_QUEUE_NAME,
    async (job: Job) => {
      logger.debug(
        { jobId: job.id, action: job.name, index: job.data.index },
        'Processing search indexing job',
      );

      try {
        const { index, action, data } = assertSearchJobData(job.data);

        if (action === 'add') {
          await meili.index(index).addDocuments(data as never);
        } else if (action === 'update') {
          await meili.index(index).updateDocuments(data as never);
        } else {
          await meili.index(index).deleteDocuments(data as never);
        }

        return { success: true, processedAt: new Date().toISOString() };
      } catch (error: unknown) {
        logger.error({ err: error }, 'Error during search indexing');
        throw error;
      }
    },
    { connection },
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
