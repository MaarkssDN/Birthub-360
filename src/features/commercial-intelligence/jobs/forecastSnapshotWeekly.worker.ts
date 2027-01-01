// Onda 43: o model ForecastSnapshot existe desde a migration 20260827020000_forecast_snapshot
// (ver PrismaForecastSnapshotStore.ts) mas nenhum cron/worker jamais o populava em produção — a
// tabela era uma estrutura viva sem processo real que a alimentasse (handoff
// onda-39/04-para-16-cron-forecast-snapshot-semanal.md). Este worker fecha esse gap: uma vez por
// semana, para cada organização com pipeline ativo, calcula o ExecutiveOverview do mês corrente e
// grava um snapshot append-only (nunca sobrescreve — permite comparar previsto-vs-realizado
// depois, ver forecastAccuracy.ts).
import { type ConnectionOptions, Queue, Worker } from 'bullmq';
import { requestContext } from '../../../lib/async-context.js';
import { logger } from '../../../lib/logger.js';
import { prisma } from '../../../lib/prisma.js';
import { isFinalAttempt, recordDeadLetter } from '../../../lib/queue/deadLetter.js';
import { registerQueueForMetrics } from '../../../lib/queue/metrics.js';
import { connection } from '../../../lib/queue/redis.js';
import {
  CommercialIntelligenceUseCases,
  currentPeriod,
} from '../application/CommercialIntelligenceUseCases.js';
import { buildForecastSnapshot } from '../application/forecastSnapshot.js';
import { PrismaCommercialIntelligenceRepository } from '../infra/PrismaCommercialIntelligenceRepository.js';
import { PrismaForecastSnapshotStore } from '../infra/PrismaForecastSnapshotStore.js';

export const FORECAST_SNAPSHOT_QUEUE_NAME = 'forecast-snapshot-weekly-queue';

export interface ForecastSnapshotOrgResult {
  organizationId: string;
  status: 'saved' | 'failed';
}

export type ForecastSnapshotJobResult =
  | { status: 'no_organizations_with_leads' }
  | { status: 'completed'; results: ForecastSnapshotOrgResult[] };

/**
 * Corpo do job, exportado à parte do worker BullMQ (mesmo padrão de `runWeeklySalesReportJob` em
 * weeklyPdfReport.worker.ts) para permitir teste direto sem depender do agendador nem de um
 * Postgres real com RLS.
 */
export async function runForecastSnapshotWeeklyJob(
  now: Date = new Date(),
): Promise<ForecastSnapshotJobResult> {
  logger.info('Iniciando job de snapshot semanal de forecast (todas as organizações com leads)');

  const repository = new PrismaCommercialIntelligenceRepository();
  const useCases = new CommercialIntelligenceUseCases(repository);
  const store = new PrismaForecastSnapshotStore();
  const period = currentPeriod(now);

  // Descoberta cross-tenant SOMENTE sobre `Organization` (allowlist Semgrep/RLS:
  // bypass só para listar ids); `Lead` nunca é lido sob bypass. A existência de lead
  // não soft-deletado é conferida por organização, sob RLS real de tenant, em ordem
  // determinística. Todo cálculo/gravação também roda em `run({ tenantId })`.
  const organizations = await requestContext.run({ bypassRls: true }, () =>
    prisma.organization.findMany({ select: { id: true } }),
  );
  const failures: unknown[] = [];
  const orgIds: string[] = [];
  for (const organizationId of organizations.map((org) => org.id).sort()) {
    try {
      const lead = await requestContext.run({ tenantId: organizationId }, () =>
        prisma.lead.findFirst({
          where: { organizationId, deletedAt: null },
          select: { id: true },
        }),
      );
      if (lead) orgIds.push(organizationId);
    } catch (err: any) {
      failures.push(err);
      logger.error(
        { err, organizationId, period },
        'Falha ao verificar leads da organização para snapshot de forecast',
      );
    }
  }

  if (orgIds.length === 0) {
    if (failures.length > 0) throw failures[0];
    return { status: 'no_organizations_with_leads' };
  }

  const results: ForecastSnapshotOrgResult[] = [];

  for (const organizationId of orgIds) {
    try {
      await requestContext.run({ tenantId: organizationId }, async () => {
        const overview = await useCases.executiveOverview(organizationId, { month: period }, now);
        const record = buildForecastSnapshot(organizationId, overview, now);
        await store.save(record);
      });
      results.push({ organizationId, status: 'saved' });
    } catch (err: any) {
      failures.push(err);
      logger.error(
        { err, organizationId, period },
        'Falha ao calcular/gravar snapshot de forecast desta organização',
      );
      results.push({ organizationId, status: 'failed' });
    }
  }

  logger.info({ period, results }, 'Snapshot semanal de forecast processado (por organização)');
  // Nenhum snapshot gravado com organizações elegíveis = falha do job (retry/DLQ),
  // nunca "completed" com tudo falhando. Falha parcial mantém results explícito.
  if (failures.length > 0 && !results.some((r) => r.status === 'saved')) {
    throw failures[0];
  }
  return { status: 'completed', results };
}

export function createForecastSnapshotWorker() {
  const worker = new Worker(
    FORECAST_SNAPSHOT_QUEUE_NAME,
    async () => runForecastSnapshotWeeklyJob(),
    { connection: connection as ConnectionOptions, concurrency: 1 },
  );

  worker.on('failed', (job, err) => {
    logger.error({ err, jobId: job?.id }, 'Forecast snapshot worker job falhou');
    if (!job || !isFinalAttempt(job.attemptsMade, job.opts.attempts)) return;
    void recordDeadLetter({
      queue: FORECAST_SNAPSHOT_QUEUE_NAME,
      jobId: job.id,
      jobName: job.name,
      attemptsMade: job.attemptsMade,
      error: err,
    });
  });

  worker.on('error', (err) => {
    logger.warn(
      { message: err.message },
      'ForecastSnapshot worker error suppressed (Redis offline)',
    );
  });

  return worker;
}

export async function scheduleForecastSnapshotJob() {
  const queue = new Queue(FORECAST_SNAPSHOT_QUEUE_NAME, {
    connection: connection as ConnectionOptions,
  });
  registerQueueForMetrics(FORECAST_SNAPSHOT_QUEUE_NAME, queue);

  // Roda toda segunda-feira 06:00 (0 6 * * 1) — antes do expediente comercial começar, com dado
  // do fim da semana anterior já consolidado.
  // BullMQ v6 removeu `repeat` de `Queue.add` (viraria um job avulso, nunca mais se repete) —
  // agendamento recorrente agora exige `upsertJobScheduler`, idempotente pelo id abaixo.
  await queue.upsertJobScheduler(
    'forecast-snapshot-weekly',
    { pattern: '0 6 * * 1' },
    {
      name: 'forecast-snapshot-weekly',
      data: {},
    },
  );

  logger.info('Forecast snapshot weekly job scheduled (cron: 0 6 * * 1)');
}
