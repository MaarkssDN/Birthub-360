import { type ConnectionOptions, Queue, Worker } from 'bullmq';
import { requestContext } from '../../../lib/async-context.js';
import { logger } from '../../../lib/logger.js';
import { prisma } from '../../../lib/prisma.js';
import { isFinalAttempt, recordDeadLetter } from '../../../lib/queue/deadLetter.js';
import { registerQueueForMetrics } from '../../../lib/queue/metrics.js';
import { SCHEDULER_SCAN_DEFAULTS } from '../../../lib/queue/queueDefaults.js';
import { connection } from '../../../lib/queue/redis.js';
import { previewContactDuplicates } from '../deduplication/contactDedupExecutor.js';

export const DEDUP_QUEUE_NAME = 'deduplication-queue';

/** Teto de contatos por organização numa varredura (mesmo padrão do preview). */
export const DEDUP_SCAN_CONTACT_LIMIT = 2000;

export interface DeduplicationOrgResult {
  organizationId: string;
  /** Grupos candidatos a duplicata (preview da Jade 48; nenhum merge executado). */
  candidateGroups: number;
  preselectedGroups: number;
  groupsByTier: Record<string, number>;
  /** true quando a org tem mais contatos que o teto e a varredura foi parcial. */
  truncated: boolean;
}

export interface DeduplicationScanDeps {
  listOrganizationIds: () => Promise<string[]>;
  preview: typeof previewContactDuplicates;
}

const defaultDeps: DeduplicationScanDeps = {
  // Organization está no allowlist de bypass (BYPASS_RLS_ALLOWED_MODELS);
  // o preview de cada org roda dentro do tenant real, sem bypass.
  listOrganizationIds: () =>
    requestContext.run({ bypassRls: true }, async () => {
      const orgs = await prisma.organization.findMany({ select: { id: true } });
      return orgs.map((org) => org.id);
    }),
  preview: previewContactDuplicates,
};

/**
 * Varredura semanal de candidatos a duplicata (Jade 48 fatia 1b, passo 5 —
 * Pina 23). Somente leitura: usa o preview stateless do executor
 * (grupos/tiers/fingerprint, ignores já excluídos) e NUNCA executa merge —
 * merge é decisão humana via rota ADMIN/GESTOR com planHash.
 *
 * Isolamento: uma organização por vez, dentro do contexto do tenant
 * (preview sem bypass; executor sem allowlist nova — requisito Nilo 13).
 * Falha numa org não interrompe as demais, mas o job falha no fim se
 * qualquer org falhou (sem sucesso falso): retry é seguro porque a
 * varredura é idempotente (SCHEDULER_SCAN_DEFAULTS, attempts 3).
 * Log só com contagens — nenhum PII, id de contato ou chave forte.
 */
export async function runDeduplicationJob(
  deps: DeduplicationScanDeps = defaultDeps,
): Promise<DeduplicationOrgResult[]> {
  logger.info('Iniciando varredura de candidatos a duplicata (sem merge)');

  const organizationIds = await deps.listOrganizationIds();
  const results: DeduplicationOrgResult[] = [];
  const failedOrganizationIds: string[] = [];

  for (const organizationId of organizationIds) {
    try {
      const result = await requestContext.run({ tenantId: organizationId }, async () => {
        const { groups, truncated } = await deps.preview(organizationId, {
          limit: DEDUP_SCAN_CONTACT_LIMIT,
        });
        const groupsByTier: Record<string, number> = {};
        for (const group of groups) {
          groupsByTier[group.tier] = (groupsByTier[group.tier] ?? 0) + 1;
        }
        return {
          organizationId,
          candidateGroups: groups.length,
          preselectedGroups: groups.filter((group) => group.preselected).length,
          groupsByTier,
          truncated,
        };
      });
      results.push(result);
      logger.info(
        {
          organizationId,
          candidateGroups: result.candidateGroups,
          preselectedGroups: result.preselectedGroups,
          groupsByTier: result.groupsByTier,
          truncated: result.truncated,
        },
        'Varredura de candidatos a duplicata concluída para a organização.',
      );
    } catch (err) {
      failedOrganizationIds.push(organizationId);
      logger.error(
        { err, organizationId },
        'Varredura de candidatos a duplicata falhou para a organização; seguindo para as demais.',
      );
    }
  }

  if (failedOrganizationIds.length > 0) {
    throw new Error(
      `Varredura de duplicatas falhou em ${failedOrganizationIds.length} organização(ões): ${failedOrganizationIds.join(', ')}`,
    );
  }

  return results;
}

export function createDeduplicationWorker() {
  const worker = new Worker(
    DEDUP_QUEUE_NAME,
    async () => {
      const results = await runDeduplicationJob();
      return {
        organizations: results.length,
        candidateGroups: results.reduce((sum, r) => sum + r.candidateGroups, 0),
        preselectedGroups: results.reduce((sum, r) => sum + r.preselectedGroups, 0),
        truncatedOrganizations: results.filter((r) => r.truncated).length,
      };
    },
    {
      connection: connection as ConnectionOptions,
      concurrency: 1,
    },
  );

  worker.on('failed', (job, err) => {
    logger.error({ err, jobId: job?.id }, 'Deduplication worker job falhou');
    if (!job || !isFinalAttempt(job.attemptsMade, job.opts.attempts)) return;
    // Scan global sem organização única: recordDeadLetter registra a falha
    // honesta missing_organization em log (tenant de sistema é decisão
    // pendente do item 27, não improvisar aqui).
    void recordDeadLetter({
      queue: DEDUP_QUEUE_NAME,
      jobId: job.id,
      jobName: job.name,
      attemptsMade: job.attemptsMade,
      error: err,
    });
  });

  worker.on('error', (err) => {
    logger.warn({ err }, 'Deduplication worker error suppressed (Redis offline)');
  });

  return worker;
}

export async function scheduleDeduplicationJob() {
  const queue = new Queue(DEDUP_QUEUE_NAME, {
    connection: connection as ConnectionOptions,
    // Scan idempotente somente leitura: retry cobre falha transitória sem
    // esperar o próximo domingo; falha retida 7d (política governed).
    defaultJobOptions: SCHEDULER_SCAN_DEFAULTS,
  });
  registerQueueForMetrics(DEDUP_QUEUE_NAME, queue);

  // Roda domingo meia-noite (0 0 * * 0).
  // BullMQ v6 removeu `repeat` de `Queue.add` (viraria um job avulso, nunca mais se repete) —
  // agendamento recorrente agora exige `upsertJobScheduler`, idempotente pelo id abaixo.
  await queue.upsertJobScheduler(
    'weekly-dedup',
    { pattern: '0 0 * * 0' },
    {
      name: 'weekly-dedup',
      data: {},
    },
  );

  logger.info('Deduplication job scheduled (cron: 0 0 * * 0)');
}
