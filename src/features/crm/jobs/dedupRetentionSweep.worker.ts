import { type ConnectionOptions, Queue, Worker } from 'bullmq';
import { requestContext } from '../../../lib/async-context.js';
import { logger } from '../../../lib/logger.js';
import { prisma } from '../../../lib/prisma.js';
import { isFinalAttempt, recordDeadLetter } from '../../../lib/queue/deadLetter.js';
import { registerQueueForMetrics } from '../../../lib/queue/metrics.js';
import { SCHEDULER_SCAN_DEFAULTS } from '../../../lib/queue/queueDefaults.js';
import { connection } from '../../../lib/queue/redis.js';
import { expireDedupJournals } from '../deduplication/contactDedupExecutor.js';

export const DEDUP_RETENTION_SWEEP_QUEUE_NAME = 'dedup-retention-sweep-queue';

export interface DedupRetentionSweepOrgResult {
  organizationId: string;
  /** Journals EXECUTED vencidos expirados e com snapshot expurgado. */
  expired: number;
}

export interface DedupRetentionSweepDeps {
  listOrganizationIds: () => Promise<string[]>;
  expire: typeof expireDedupJournals;
  now?: () => Date;
}

const defaultDeps: DedupRetentionSweepDeps = {
  // Organization está no allowlist de bypass (BYPASS_RLS_ALLOWED_MODELS);
  // o expurgo de cada org roda dentro do tenant real, sem bypass novo
  // (ressalva Nilo 13: expiração sem bypass automático).
  listOrganizationIds: () =>
    requestContext.run({ bypassRls: true }, async () => {
      const orgs = await prisma.organization.findMany({ select: { id: true } });
      return orgs.map((org) => org.id);
    }),
  expire: expireDedupJournals,
};

/**
 * Sweep diário de expurgo do snapshot dedup (Jade 48 fatia 1b, passo 5 —
 * Olavo 15, revisão Dora 08). Fim da janela de reversão de 30 dias =
 * journal EXECUTED vencido vira EXPIRED e os snapshots cifrados são
 * apagados (`snapshotPurgedAt` registra o expurgo), restando só o
 * metadado para auditoria. A lógica por tenant é do executor da Jade
 * (`expireDedupJournals`); este job só agenda e itera organizações.
 *
 * Isolamento: uma organização por vez, dentro do contexto do tenant.
 * Falha numa org não interrompe as demais, mas o job falha no fim se
 * qualquer org falhou (sem sucesso falso): retry é seguro porque o
 * expurgo é idempotente — journal já EXPIRED não volta a ser elegível.
 * Log só com contagens — nenhum PII, id de contato ou snapshot.
 */
export async function runDedupRetentionSweep(
  deps: DedupRetentionSweepDeps = defaultDeps,
): Promise<DedupRetentionSweepOrgResult[]> {
  logger.info('Iniciando sweep de expurgo de snapshots dedup vencidos');

  const now = deps.now?.() ?? new Date();
  const organizationIds = await deps.listOrganizationIds();
  const results: DedupRetentionSweepOrgResult[] = [];
  const failedOrganizationIds: string[] = [];

  for (const organizationId of organizationIds) {
    try {
      const { expired } = await requestContext.run({ tenantId: organizationId }, () =>
        deps.expire({ organizationId, now }),
      );
      results.push({ organizationId, expired });
      if (expired > 0) {
        logger.info(
          { organizationId, expired },
          'Snapshots dedup vencidos expurgados para a organização.',
        );
      }
    } catch (err) {
      failedOrganizationIds.push(organizationId);
      logger.error(
        { err, organizationId },
        'Sweep de expurgo dedup falhou para a organização; seguindo para as demais.',
      );
    }
  }

  if (failedOrganizationIds.length > 0) {
    throw new Error(
      `Sweep de expurgo dedup falhou em ${failedOrganizationIds.length} organização(ões): ${failedOrganizationIds.join(', ')}`,
    );
  }

  return results;
}

export function createDedupRetentionSweepWorker() {
  const worker = new Worker(
    DEDUP_RETENTION_SWEEP_QUEUE_NAME,
    async () => {
      const results = await runDedupRetentionSweep();
      return {
        organizations: results.length,
        expired: results.reduce((sum, r) => sum + r.expired, 0),
      };
    },
    {
      connection: connection as ConnectionOptions,
      concurrency: 1,
    },
  );

  worker.on('failed', (job, err) => {
    logger.error({ err, jobId: job?.id }, 'Dedup retention sweep job falhou');
    if (!job || !isFinalAttempt(job.attemptsMade, job.opts.attempts)) return;
    // Sweep global sem organização única: recordDeadLetter registra a
    // falha honesta missing_organization em log (mesmo padrão do scan
    // da Pina; tenant de sistema é decisão do item 27).
    void recordDeadLetter({
      queue: DEDUP_RETENTION_SWEEP_QUEUE_NAME,
      jobId: job.id,
      jobName: job.name,
      attemptsMade: job.attemptsMade,
      error: err,
    });
  });

  worker.on('error', (err) => {
    logger.warn({ err }, 'Dedup retention sweep worker error suppressed (Redis offline)');
  });

  return worker;
}

export async function scheduleDedupRetentionSweepJob() {
  const queue = new Queue(DEDUP_RETENTION_SWEEP_QUEUE_NAME, {
    connection: connection as ConnectionOptions,
    // Expurgo idempotente: retry cobre falha transitória sem esperar o
    // próximo dia; falha retida 7d (política governed).
    defaultJobOptions: SCHEDULER_SCAN_DEFAULTS,
  });
  registerQueueForMetrics(DEDUP_RETENTION_SWEEP_QUEUE_NAME, queue);

  // Diário 04:30 — depois do landing (04:15), antes do expediente.
  // BullMQ v6: agendamento recorrente exige upsertJobScheduler,
  // idempotente pelo id abaixo.
  await queue.upsertJobScheduler(
    'daily-dedup-retention-sweep',
    { pattern: '30 4 * * *' },
    {
      name: 'daily-dedup-retention-sweep',
      data: {},
    },
  );

  logger.info('Dedup retention sweep job scheduled (cron: 30 4 * * *)');
}
