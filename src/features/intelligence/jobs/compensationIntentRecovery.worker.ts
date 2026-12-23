import { type ConnectionOptions, Queue, Worker } from 'bullmq';
import { requestContext } from '../../../lib/async-context.js';
import { logger } from '../../../lib/logger.js';
import { prisma } from '../../../lib/prisma.js';
import { isFinalAttempt, recordDeadLetter } from '../../../lib/queue/deadLetter.js';
import { registerQueueForMetrics } from '../../../lib/queue/metrics.js';
import { SCHEDULER_SCAN_DEFAULTS } from '../../../lib/queue/queueDefaults.js';
import { connection } from '../../../lib/queue/redis.js';
import {
  claimCompensationIntentFullSweep,
  claimDueCompensationIntentOrganizations,
  forgetCompensationIntentOrganization,
  recoverExpiredCompensationIntents,
  registerCompensationIntentOrganization,
} from '../services/compensation-intent.service.js';
import { recordCompensationIntentRecoverySweep } from './compensation-intent-metrics.js';

export const COMPENSATION_INTENT_RECOVERY_QUEUE_NAME = 'compensation-intent-recovery-queue';

/**
 * Tick alinhado ao throttle cheio da varredura por organização (60s): mais
 * frequente só redescobriria organizações para receber `throttled`. A graça
 * do intent é de 10min, então o atraso adicional máximo sem tráfego é um
 * tick. Backlog conhecido usa a janela curta do próprio serviço (5s) nas
 * rodadas extras abaixo, sem esperar o próximo tick.
 */
const RECOVERY_TICK_MS = 60_000;
const BACKLOG_RETRY_DELAY_MS = 5_100;
const MAX_BACKLOG_ROUNDS = 12;
/**
 * Escala: tick normal varre só organizações registradas vencidas (lote
 * limitado); listar/varrer todas é o fallback horário do serviço.
 * Concorrência limitada por rodada: sequencial fazia uma org lenta
 * atrasar todas as seguintes além do tick; sem teto, rajada no banco.
 */
const DUE_ORGANIZATIONS_BATCH = 200;
/**
 * Um único lote por tick fazia drenagem em massa esperar 60s por 200
 * organizações mesmo com o tick ocioso. Lotes seguintes são reivindicados
 * no mesmo tick, mas com teto de lotes e orçamento de tempo: sem teto,
 * backlog gigante monopolizaria o worker e atrasaria o próximo tick.
 * Reivindicadas ficam no lease até a manutenção final, então lote
 * seguinte não reivindica de novo quem já foi processado neste tick.
 */
const MAX_DUE_BATCHES_PER_TICK = 10;
const DUE_BATCH_TIME_BUDGET_MS = 50_000;
const SWEEP_CONCURRENCY = 5;

export interface CompensationIntentRecoverySweepResult {
  /** true = fallback horário/registro indisponível varreu todas. */
  fullSweep: boolean;
  /** Lotes de organizações vencidas reivindicados neste tick (0 no full). */
  dueBatches: number;
  /**
   * Último lote veio cheio e teto/orçamento parou a drenagem: provável
   * restante vencido p/ o próximo tick (não é contagem exata).
   */
  dueBatchCapReached: boolean;
  organizationsProcessed: number;
  organizationsThrottled: number;
  organizationsFailed: number;
  /** Organizações ainda com backlog conhecido ao fim das rodadas limitadas. */
  backlogOrganizations: number;
  recoveredOrphans: number;
  confirmedCleaned: number;
  quarantined: number;
  quarantinePurged: number;
  pendingScanned: number;
  confirmedScanned: number;
}

export interface CompensationIntentRecoverySweepOptions {
  /** Rodadas extras só para organizações com backlog (default 12). */
  maxBacklogRounds?: number;
  /** Espera entre rodadas de backlog (default 5,1s — janela curta do serviço). */
  backlogDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: number;
  dueBatchLimit?: number;
  /** Teto de lotes vencidos por tick (default 10). */
  maxDueBatches?: number;
  /** Orçamento p/ reivindicar lote seguinte (default 50s). */
  dueBatchBudgetMs?: number;
  concurrency?: number;
}

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Corpo do job, exportado à parte do worker BullMQ (mesmo padrão de
 * `runAgentMemoryCleanupSweep`) para ser testável sem Redis/BullMQ reais.
 *
 * Gap real corrigido: a recuperação de intents só rodava de forma
 * oportunística nas leituras de report/intelligence — organização sem
 * tráfego mantinha órfão/marcador indefinidamente, mesmo com throttle,
 * backoff compartilhado e trava distribuída já prontos no serviço.
 *
 * Descoberta cross-tenant só lista `Organization` (allowlist de bypass);
 * `AuditLog` nunca é lido sob bypass. Cada organização drena dentro do
 * tenant real e sem `force`: throttle/backoff/trava do serviço continuam
 * sendo a autoridade — tick concorrente com leitura oportunística ou outra
 * réplica recebe `throttled`, nunca duplica a varredura.
 */
export async function runCompensationIntentRecoverySweep(
  options: CompensationIntentRecoverySweepOptions = {},
): Promise<CompensationIntentRecoverySweepResult> {
  const maxBacklogRounds = options.maxBacklogRounds ?? MAX_BACKLOG_ROUNDS;
  const backlogDelayMs = options.backlogDelayMs ?? BACKLOG_RETRY_DELAY_MS;
  const sleep = options.sleep ?? defaultSleep;
  const now = options.now ?? Date.now();
  const concurrency = Math.max(1, options.concurrency ?? SWEEP_CONCURRENCY);
  const dueBatchLimit = Math.max(1, options.dueBatchLimit ?? DUE_ORGANIZATIONS_BATCH);
  const maxDueBatches = Math.max(1, options.maxDueBatches ?? MAX_DUE_BATCHES_PER_TICK);
  const dueBatchBudgetMs = options.dueBatchBudgetMs ?? DUE_BATCH_TIME_BUDGET_MS;
  const startedAt = Date.now();

  const result: CompensationIntentRecoverySweepResult = {
    fullSweep: false,
    dueBatches: 0,
    dueBatchCapReached: false,
    organizationsProcessed: 0,
    organizationsThrottled: 0,
    organizationsFailed: 0,
    backlogOrganizations: 0,
    recoveredOrphans: 0,
    confirmedCleaned: 0,
    quarantined: 0,
    quarantinePurged: 0,
    pendingScanned: 0,
    confirmedScanned: 0,
  };
  const throttledOrganizations = new Set<string>();
  const failedOrganizations = new Set<string>();
  // Desfecho final por org p/ manter o registro: limpa sai, suja fica/entra.
  const dirtyOrganizations = new Set<string>();
  const selected: { organizationId: string; dueAt?: number }[] = [];

  const processSelected = async (
    batch: { organizationId: string; dueAt?: number }[],
  ): Promise<void> => {
    selected.push(...batch);
    result.organizationsProcessed += batch.length;
    let pending = batch;
    for (let round = 0; round <= maxBacklogRounds; round++) {
      const backlog: typeof batch = [];
      let cursor = 0;
      const runOne = async (): Promise<void> => {
        while (cursor < pending.length) {
          const entry = pending[cursor++];
          const organizationId = entry.organizationId;
          try {
            const recovery = await requestContext.run({ tenantId: organizationId }, () =>
              recoverExpiredCompensationIntents(organizationId),
            );
            result.recoveredOrphans += recovery.recoveredOrphans;
            result.confirmedCleaned += recovery.confirmedCleaned;
            result.quarantined += recovery.quarantined;
            result.quarantinePurged += recovery.quarantinePurged;
            result.pendingScanned += recovery.pendingScanned;
            result.confirmedScanned += recovery.confirmedScanned;
            if (recovery.throttled) throttledOrganizations.add(organizationId);
            if (recovery.failed) failedOrganizations.add(organizationId);
            if (recovery.backlogRemaining || recovery.failed || recovery.throttled) {
              dirtyOrganizations.add(organizationId);
            } else {
              dirtyOrganizations.delete(organizationId);
            }
            // Backlog com falha também volta: se o backoff do serviço já
            // alongou a janela, a próxima rodada recebe `throttled` e sai —
            // quem decide o ritmo é o serviço, não este worker.
            if (recovery.backlogRemaining && !recovery.throttled) backlog.push(entry);
          } catch (err) {
            failedOrganizations.add(organizationId);
            dirtyOrganizations.add(organizationId);
            logger.error(
              { err, organizationId },
              'Falha inesperada ao drenar intents de compensação desta organização',
            );
          }
        }
      };
      await Promise.all(
        Array.from({ length: Math.min(concurrency, pending.length) }, () => runOne()),
      );

      if (backlog.length === 0 || round === maxBacklogRounds) {
        result.backlogOrganizations += backlog.length;
        break;
      }
      pending = backlog;
      await sleep(backlogDelayMs);
    }
  };

  // Seleção em escala: tick normal só as registradas vencidas; varredura
  // completa (todas) é fallback horário reivindicado no Redis ou quando o
  // registro está indisponível. Intent legado/sem registro é descoberto
  // no fallback; org suja achada nele entra no registro p/ retry no
  // próximo tick, sem esperar outra hora.
  let fullSweep = await claimCompensationIntentFullSweep(now);
  if (!fullSweep) {
    // Drena lotes seguintes no mesmo tick enquanto o anterior vier cheio,
    // até o teto de lotes/orçamento. Manutenção do registro só no fim:
    // reivindicadas seguem no lease (score futuro) e não voltam no claim
    // seguinte; suja só volta vencida depois de todos os lotes.
    for (let batchIndex = 0; batchIndex < maxDueBatches; batchIndex++) {
      const dueOrganizations = await claimDueCompensationIntentOrganizations(now, dueBatchLimit);
      if (dueOrganizations === null) {
        if (result.dueBatches === 0) {
          fullSweep = true;
        } else {
          // Registro caiu no meio: já processadas não são revarridas no
          // fallback (duplicaria neste tick); restante fica p/ próximo
          // tick/fallback horário e o teto declara o provável restante.
          result.dueBatchCapReached = true;
        }
        break;
      }
      result.dueBatches++;
      await processSelected(dueOrganizations);
      if (dueOrganizations.length < dueBatchLimit) break;
      if (batchIndex + 1 >= maxDueBatches || Date.now() - startedAt >= dueBatchBudgetMs) {
        result.dueBatchCapReached = true;
        break;
      }
    }
  }
  if (fullSweep) {
    const organizations = await requestContext.run({ bypassRls: true }, () =>
      prisma.organization.findMany({ select: { id: true }, orderBy: { id: 'asc' } }),
    );
    await processSelected(
      organizations.map((organization) => ({ organizationId: organization.id })),
    );
  }
  result.fullSweep = fullSweep;

  // Manutenção do registro pelo desfecho: limpa reivindicada sai (só
  // se o score do lease não mudou); suja volta vencida em `now` — o
  // claim tinha avançado o score p/ o lease e o LT baixa p/ `now`,
  // atrás das vencidas ainda não reivindicadas, sem famintar o lote
  // seguinte nem esperar o lease. Suja da varredura completa idem.
  // Manutenção com a mesma concorrência limitada: até 2.000 organizações
  // por tick em awaits sequenciais atrasariam o fim do tick sem ganho.
  let maintenanceCursor = 0;
  const maintainOne = async (): Promise<void> => {
    while (maintenanceCursor < selected.length) {
      const entry = selected[maintenanceCursor++];
      if (dirtyOrganizations.has(entry.organizationId)) {
        await registerCompensationIntentOrganization(entry.organizationId, now);
      } else if (entry.dueAt !== undefined) {
        await forgetCompensationIntentOrganization(entry.organizationId, entry.dueAt);
      }
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(concurrency, selected.length) }, () => maintainOne()),
  );

  result.organizationsThrottled = throttledOrganizations.size;
  result.organizationsFailed = failedOrganizations.size;

  recordCompensationIntentRecoverySweep(result);

  const log =
    result.organizationsFailed > 0 || result.backlogOrganizations > 0 || result.dueBatchCapReached
      ? logger.warn.bind(logger)
      : logger.info.bind(logger);
  log(result, 'Drenagem periódica de intents de compensação concluída');
  return result;
}

export function createCompensationIntentRecoveryWorker() {
  const worker = new Worker(
    COMPENSATION_INTENT_RECOVERY_QUEUE_NAME,
    async () => runCompensationIntentRecoverySweep(),
    {
      connection: connection as ConnectionOptions,
      concurrency: 1,
    },
  );

  worker.on('failed', (job, err) => {
    logger.error({ err, jobId: job?.id }, 'Compensation intent recovery worker job falhou');
    if (!job || !isFinalAttempt(job.attemptsMade, job.opts.attempts)) return;
    void recordDeadLetter({
      queue: COMPENSATION_INTENT_RECOVERY_QUEUE_NAME,
      jobId: job.id,
      jobName: job.name,
      attemptsMade: job.attemptsMade,
      error: err,
    });
  });

  worker.on('error', (err) => {
    logger.warn(
      { message: err.message },
      'CompensationIntentRecovery worker error suppressed (Redis offline)',
    );
  });

  return worker;
}

export async function scheduleCompensationIntentRecoveryJob() {
  const queue = new Queue(COMPENSATION_INTENT_RECOVERY_QUEUE_NAME, {
    connection: connection as ConnectionOptions,
    defaultJobOptions: SCHEDULER_SCAN_DEFAULTS,
  });
  registerQueueForMetrics(COMPENSATION_INTENT_RECOVERY_QUEUE_NAME, queue);
  // BullMQ v6 removeu `repeat` de `Queue.add` — agendamento recorrente exige
  // `upsertJobScheduler`, idempotente pelo id abaixo (embedded e dedicado
  // podem agendar sem duplicar o tick).
  await queue.upsertJobScheduler(
    'compensation-intent-recovery-tick',
    { every: RECOVERY_TICK_MS },
    { name: 'drain-compensation-intents', data: {} },
  );

  logger.info({ everyMs: RECOVERY_TICK_MS }, 'Compensation intent recovery job scheduled');
}
