import { Queue, Worker } from 'bullmq';
import { Pool } from 'pg';
import { env } from '../../config/env.js';
import { checkpointer } from '../ai/checkpointer.js';
import {
  buildCheckpointerPrunePageQuery,
  buildCheckpointerThreadSummaryQuery,
  CheckpointerPruneAccumulator,
  isCheckpointerThreadStillEligible,
  shouldRestartCheckpointerPruneSnapshot,
} from '../ai/checkpointerPrune.js';
import { logger } from '../logger.js';
import { SCHEDULER_SCAN_DEFAULTS } from './queueDefaults.js';
import { isFinalAttempt, recordDeadLetter } from './deadLetter.js';
import { connection, queuesEnabled } from './redis.js';

export const CHECKPOINTER_PRUNE_QUEUE_NAME = 'checkpointer-prune';

export const checkpointerPruneQueue = queuesEnabled
  ? new Queue(CHECKPOINTER_PRUNE_QUEUE_NAME, {
      connection,
      defaultJobOptions: SCHEDULER_SCAN_DEFAULTS,
    })
  : null;

if (checkpointerPruneQueue) {
  checkpointerPruneQueue.on('error', (err) =>
    logger.warn({ message: err.message }, 'checkpointerPruneQueue offline'),
  );
}

const PRUNE_EVERY_MS = 24 * 60 * 60 * 1000; // 1 day
const THREAD_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const PRUNE_BATCH_LIMIT = 500;
// Bound de volume da leitura: páginas keyset de threads + timeout por página.
// Sem índice/schema novo a varredura total segue proporcional aos checkpoints,
// mas transferência/memória por página e tempo de uma query são limitados;
// estouro de timeout falha o job (fail-closed, nada é apagado).
const PRUNE_PAGE_LIMIT = 1000;
const PRUNE_PAGE_TIMEOUT_MS = 30_000;
// Teto do snapshot por segmento: transação REPEATABLE READ aberta segura o
// horizonte xmin e retarda o vacuum. Sem teto, o snapshot duraria a
// varredura inteira (páginas × até 30s). Segmento reinicia (COMMIT + BEGIN)
// ao atingir tempo ou páginas; pior caso de horizonte segurado é o teto de
// tempo mais uma página em voo (<= 60s + 30s). Contagens consistentes por
// segmento; deleção segue protegida pela revalidação fresca pré-delete.
const PRUNE_SNAPSHOT_SEGMENT_MAX_MS = 60_000;
const PRUNE_SNAPSHOT_SEGMENT_MAX_PAGES = 20;

interface CheckpointerPruneJobData {
  /** true = só inventário/contagens, sem apagar nada. */
  dryRun?: boolean;
}

function parseJobData(data: unknown): CheckpointerPruneJobData {
  if (data === undefined || data === null) return {};
  if (typeof data !== 'object') {
    throw new Error('checkpointer prune: payload do job inválido');
  }
  const { dryRun } = data as { dryRun?: unknown };
  if (dryRun !== undefined && typeof dryRun !== 'boolean') {
    throw new Error('checkpointer prune: dryRun deve ser boolean');
  }
  return { dryRun };
}

export function createCheckpointerPruneWorker(): Worker | null {
  if (!queuesEnabled) return null;

  const worker = new Worker(
    CHECKPOINTER_PRUNE_QUEUE_NAME,
    async (job) => {
      const { dryRun } = parseJobData(job.data);
      logger.info({ dryRun: dryRun === true }, 'Starting LangGraph checkpointer prune job...');
      const pool = new Pool({
        connectionString: env.DATABASE_URL || process.env.DATABASE_URL || '',
        max: 1,
        connectionTimeoutMillis: 5_000,
      });

      try {
        const client = await pool.connect();
        try {
          // Atividade real da thread = maior `ts` ISO dos checkpoints (o JSONB
          // gravado pelo PostgresSaver carrega o `ts` do checkpoint). Qualquer
          // checkpoint sem `ts` ISO conta como inválido e bloqueia a thread
          // no plano (fail-closed) — nome da thread sozinho nunca apaga.
          // Leitura paginada keyset + acumulador com retenção limitada:
          // o inventário inteiro nunca materializa na memória do worker.
          await client.query("SELECT set_config('statement_timeout', $1, false)", [
            String(PRUNE_PAGE_TIMEOUT_MS),
          ]);
          // Processo travado entre páginas não pode segurar o snapshot/xmin
          // indefinidamente: sessão ociosa dentro da transação é encerrada
          // pelo Postgres (fail-closed, job falha e nada é apagado).
          await client.query(
            "SELECT set_config('idle_in_transaction_session_timeout', $1, false)",
            [String(PRUNE_PAGE_TIMEOUT_MS)],
          );
          const pruneOptions = {
            nowMs: Date.now(),
            maxAgeMs: THREAD_MAX_AGE_MS,
            batchLimit: PRUNE_BATCH_LIMIT,
          };
          const accumulator = new CheckpointerPruneAccumulator(pruneOptions);
          // Snapshot do inventário por segmento: sem transação, cada página
          // em READ COMMITTED enxerga um estado diferente (thread
          // criada/ativada entre páginas entra ou some sem consistência);
          // com transação única, o horizonte xmin fica segurado a varredura
          // inteira e o vacuum atrasa proporcionalmente. REPEATABLE READ
          // READ ONLY por segmento com teto de tempo/páginas equilibra os
          // dois: contagens consistentes por segmento, cursor keyset
          // monotônico sem dupla contagem entre segmentos, e a deleção
          // acontece depois do COMMIT final, com revalidação fresca.
          await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
          let afterThreadId: string | null = null;
          let pages = 0;
          let snapshotSegments = 1;
          let segmentStartedAtMs = Date.now();
          let segmentPages = 0;
          for (;;) {
            const pageQuery = buildCheckpointerPrunePageQuery(afterThreadId, PRUNE_PAGE_LIMIT);
            const res = await client.query<{
              thread_id: string;
              checkpoint_count: number;
              invalid_timestamp_count: number;
              last_checkpoint_at: string | null;
            }>(pageQuery.text, pageQuery.values);
            pages += 1;
            segmentPages += 1;
            if (res.rows.length === 0) break;
            accumulator.addPage(
              res.rows.map((row) => ({
                threadId: row.thread_id,
                checkpointCount: row.checkpoint_count,
                invalidTimestampCount: row.invalid_timestamp_count,
                lastCheckpointAt: row.last_checkpoint_at,
              })),
            );
            afterThreadId = res.rows[res.rows.length - 1].thread_id;
            if (res.rows.length < PRUNE_PAGE_LIMIT) break;
            if (
              shouldRestartCheckpointerPruneSnapshot({
                segmentStartedAtMs,
                nowMs: Date.now(),
                segmentPages,
                maxSegmentMs: PRUNE_SNAPSHOT_SEGMENT_MAX_MS,
                maxSegmentPages: PRUNE_SNAPSHOT_SEGMENT_MAX_PAGES,
              })
            ) {
              // Libera o horizonte xmin entre segmentos; o próximo segmento
              // enxerga estado fresco a partir do cursor.
              await client.query('COMMIT');
              await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
              snapshotSegments += 1;
              segmentStartedAtMs = Date.now();
              segmentPages = 0;
            }
          }
          await client.query('COMMIT');
          const plan = accumulator.plan();

          // Só contagens por classe no log: thread_id carrega tenant/usuário/sessão.
          logger.info(
            {
              dryRun: dryRun === true,
              counts: plan.counts,
              eligibleInBatch: plan.deleteThreadIds.length,
              hasMore: plan.hasMore,
              pages,
              snapshotSegments,
            },
            'LangGraph checkpointer prune plan',
          );

          if (dryRun) return;

          let deletedCount = 0;
          let skippedReactivatedCount = 0;
          const failures: string[] = [];
          for (const threadId of plan.deleteThreadIds) {
            try {
              // Revalidação fora do snapshot: thread reativada entre a
              // leitura e a deleção não é apagada com base no plano velho.
              const summaryQuery = buildCheckpointerThreadSummaryQuery(threadId);
              const fresh = await client.query<{
                thread_id: string;
                checkpoint_count: number;
                invalid_timestamp_count: number;
                last_checkpoint_at: string | null;
              }>(summaryQuery.text, summaryQuery.values);
              const row = fresh.rows[0];
              const stillEligible = isCheckpointerThreadStillEligible(
                row
                  ? {
                      threadId: row.thread_id,
                      checkpointCount: row.checkpoint_count,
                      invalidTimestampCount: row.invalid_timestamp_count,
                      lastCheckpointAt: row.last_checkpoint_at,
                    }
                  : null,
                pruneOptions,
              );
              if (!stillEligible) {
                skippedReactivatedCount++;
                continue;
              }
              await checkpointer.deleteThread(threadId);
              deletedCount++;
            } catch (err) {
              failures.push(threadId);
              logger.error({ err }, 'Failed to delete LangGraph thread during prune');
            }
          }

          logger.info(
            {
              deletedCount,
              skippedReactivatedCount,
              failedCount: failures.length,
              hasMore: plan.hasMore,
            },
            'Pruned old LangGraph threads.',
          );
          if (failures.length > 0) {
            throw new Error(
              `checkpointer prune: ${failures.length} thread(s) não apagada(s) de ${plan.deleteThreadIds.length}`,
            );
          }
        } catch (error) {
          // Fecha a transação do snapshot se ainda estiver aberta; ROLLBACK
          // fora de transação é no-op no Postgres.
          await client.query('ROLLBACK').catch(() => undefined);
          throw error;
        } finally {
          client.release();
        }
      } catch (error) {
        logger.error({ err: error }, 'Failed to prune checkpointer');
        throw error;
      } finally {
        await pool.end();
      }
    },
    { connection, concurrency: 1 },
  );

  worker.on('failed', (job, err) => {
    logger.error({ err, jobId: job?.id }, 'LangGraph checkpointer prune job failed');
    // B2-16: único worker de src/lib/queue sem DLQ — falha final (attempts: 1, job
    // auto-recorrente) só ia para o log e se perdia. Mesmo padrão dos demais workers.
    if (!job || !isFinalAttempt(job.attemptsMade, job.opts.attempts)) return;
    void recordDeadLetter({
      queue: CHECKPOINTER_PRUNE_QUEUE_NAME,
      jobId: job.id,
      jobName: job.name,
      organizationId: null,
      attemptsMade: job.attemptsMade,
      error: err,
      data: job.data,
    });
  });

  return worker;
}

export async function scheduleCheckpointerPrune(): Promise<void> {
  if (!checkpointerPruneQueue) return;

  await checkpointerPruneQueue.upsertJobScheduler(
    'checkpointer-prune-scheduler',
    { every: PRUNE_EVERY_MS },
    {
      name: 'run-checkpointer-prune',
      opts: {
        removeOnComplete: true,
        attempts: 1,
      },
    },
  );
}
