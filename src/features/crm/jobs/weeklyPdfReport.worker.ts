import { type ConnectionOptions, Queue, Worker } from 'bullmq';
import { env } from '../../../config/env.js';
import { requestContext } from '../../../lib/async-context.js';
import { COMMERCIAL_INTELLIGENCE_ROLES } from '../../../lib/auth/authorization.js';
import { sendEmail } from '../../../lib/email/mailer.js';
import { logger } from '../../../lib/logger.js';
import { prisma } from '../../../lib/prisma.js';
import { isFinalAttempt, recordDeadLetter } from '../../../lib/queue/deadLetter.js';
import { registerQueueForMetrics } from '../../../lib/queue/metrics.js';
import { discoverOrganizationIdsWithLeads } from '../../../lib/queue/organizationDiscovery.js';
import { connection } from '../../../lib/queue/redis.js';
import { analyticsService } from '../../analytics/analytics.service.js';
import { buildWeeklyReportText } from './weeklyReportText.js';

export const WEEKLY_PDF_QUEUE_NAME = 'weekly-pdf-report-queue';

/**
 * Corpo em texto simples do relatório semanal (N99): janela real de 7 dias
 * (`weeklySummary`) + retrato atual de funil/alertas do dashboard — nunca
 * fabricado. Antes o texto usava só o dashboard mensal rotulado como semanal,
 * sem receita, funil ou alertas.
 */
async function buildWeeklyReportTextForOrganization(organizationId: string): Promise<string> {
  const [dashData, weekly] = await Promise.all([
    analyticsService.dashboard(organizationId, 1),
    analyticsService.weeklySummary(organizationId),
  ]);

  return buildWeeklyReportText({
    weekly,
    funnel: dashData.funnel,
    pendingActivities: dashData.overview.pendingActivities,
    overdueActivities: dashData.overview.overdueActivities,
    pipelineValue: dashData.overview.pipelineValue,
    topLostReasons: dashData.lostReasons,
    performanceReport: dashData.performanceReport,
    isEmpty: dashData.isEmpty,
  });
}

export interface WeeklySalesReportOrgResult {
  organizationId: string;
  status: 'sent' | 'failed' | 'skipped_no_recipients';
  recipients?: number;
}

export type WeeklySalesReportResult =
  | { status: 'skipped_mailer_not_configured' }
  | { status: 'no_organizations_with_leads' }
  | { status: 'completed'; results: WeeklySalesReportOrgResult[] };

/**
 * Corpo do job, exportado à parte do worker BullMQ (mesmo padrão de `runDailyFollowUpScan` em
 * `followUp.worker.ts`) para permitir teste direto sem depender do agendador nem de um Postgres
 * real com RLS.
 */
export async function runWeeklySalesReportJob(): Promise<WeeklySalesReportResult> {
  logger.info('Iniciando job de relatorio semanal de vendas (todas as organizações com leads)');

  // Sem SMTP configurado, o mailer fica inerte (`MailerNotConfiguredError`) — melhor
  // registrar isso uma vez e parar do que deixar cada tentativa de envio falhar
  // silenciosamente por destinatário.
  if (!env.SMTP_HOST) {
    logger.warn(
      'Relatório semanal de vendas não enviado: SMTP_HOST não configurado (mailer inerte)',
    );
    return { status: 'skipped_mailer_not_configured' };
  }

  const failures: unknown[] = [];
  const orgIds = await discoverOrganizationIdsWithLeads(
    failures,
    'Falha ao verificar leads da organização para relatório semanal',
  );

  if (orgIds.length === 0) {
    if (failures.length > 0) throw failures[0];
    return { status: 'no_organizations_with_leads' };
  }

  const results: WeeklySalesReportOrgResult[] = [];

  for (const organizationId of orgIds) {
    try {
      await requestContext.run({ tenantId: organizationId }, async () => {
        // Mesmos papéis autorizados a ver dado financeiro consolidado do módulo
        // Comercial Inteligente (ADMIN/GESTOR, ver COMMERCIAL_INTELLIGENCE_ROLES) —
        // destinatário real do sistema, nunca um e-mail hardcoded tipo
        // "diretoria@empresa.com".
        const recipients = await prisma.user.findMany({
          where: {
            organizationId,
            role: { in: COMMERCIAL_INTELLIGENCE_ROLES as unknown as never[] },
          },
          select: { email: true },
        });

        // Um e-mail por destinatário: contas duplicadas/caixa diferente do mesmo endereço
        // não geram envios repetidos do mesmo relatório.
        const uniqueEmails = [
          ...new Map(
            recipients
              .map((r) => r.email.trim())
              .filter(Boolean)
              .map((email) => [email.toLowerCase(), email] as const),
          ).values(),
        ];
        if (uniqueEmails.length === 0) {
          results.push({ organizationId, status: 'skipped_no_recipients' });
          return;
        }

        const text = await buildWeeklyReportTextForOrganization(organizationId);

        let sent = 0;
        for (const email of uniqueEmails) {
          try {
            await sendEmail({ to: email, subject: 'Relatório Semanal de Vendas', text });
            sent++;
          } catch (err: any) {
            failures.push(err);
            logger.error(
              { err, organizationId, to: email },
              'Falha ao enviar relatório semanal para um destinatário',
            );
          }
        }
        results.push({ organizationId, status: sent > 0 ? 'sent' : 'failed', recipients: sent });
      });
    } catch (err: any) {
      failures.push(err);
      logger.error(
        { err, organizationId },
        'Falha ao gerar/enviar relatorio semanal desta organização',
      );
      results.push({ organizationId, status: 'failed' });
    }
  }

  logger.info({ results }, 'Relatório Semanal de Vendas processado (por organização)');
  // Nenhuma org enviada e nenhuma pulada legitimamente = falha do job (retry/DLQ),
  // nunca "completed" com tudo falhando. Falha parcial mantém results explícito.
  if (
    failures.length > 0 &&
    !results.some((r) => r.status === 'sent' || r.status === 'skipped_no_recipients')
  ) {
    throw failures[0];
  }
  return { status: 'completed', results };
}

export function createWeeklyPdfReportWorker() {
  const worker = new Worker(WEEKLY_PDF_QUEUE_NAME, async () => runWeeklySalesReportJob(), {
    connection: connection as ConnectionOptions,
    concurrency: 1,
  });

  worker.on('failed', (job, err) => {
    logger.error({ err, jobId: job?.id }, 'Weekly sales report worker job falhou');
    if (!job || !isFinalAttempt(job.attemptsMade, job.opts.attempts)) return;
    void recordDeadLetter({
      queue: WEEKLY_PDF_QUEUE_NAME,
      jobId: job.id,
      jobName: job.name,
      attemptsMade: job.attemptsMade,
      error: err,
    });
  });

  worker.on('error', (err) => {
    logger.warn({ message: err.message }, 'WeeklyReport worker error suppressed (Redis offline)');
  });

  return worker;
}

export async function scheduleWeeklyPdfReportJob() {
  const queue = new Queue(WEEKLY_PDF_QUEUE_NAME, {
    connection: connection as ConnectionOptions,
  });
  registerQueueForMetrics(WEEKLY_PDF_QUEUE_NAME, queue);

  // Roda sexta-feira 20:00 (0 20 * * 5).
  // BullMQ v6 removeu `repeat` de `Queue.add` (viraria um job avulso, nunca mais se repete) —
  // agendamento recorrente agora exige `upsertJobScheduler`, idempotente pelo id abaixo.
  await queue.upsertJobScheduler(
    'weekly-pdf-report',
    { pattern: '0 20 * * 5' },
    {
      name: 'weekly-sales-report',
      data: {},
    },
  );

  logger.info('Weekly Sales Report job scheduled (cron: 0 20 * * 5)');
}
