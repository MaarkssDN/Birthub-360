import { type ConnectionOptions, Queue, Worker } from 'bullmq';
import { requestContext } from '../../../lib/async-context.js';
import { logger } from '../../../lib/logger.js';
import { prisma } from '../../../lib/prisma.js';
import { isFinalAttempt, recordDeadLetter } from '../../../lib/queue/deadLetter.js';
import { registerQueueForMetrics } from '../../../lib/queue/metrics.js';
import { SCHEDULER_SCAN_DEFAULTS } from '../../../lib/queue/queueDefaults.js';
import { connection } from '../../../lib/queue/redis.js';
import { checkOptOutStatus } from '../../../shared/services/optOutCheck.service.js';
import { sendWhatsAppMessage } from '../../integrations/whatsapp/whatsapp.service.js';

export const FOLLOWUP_QUEUE_NAME = 'whatsapp-followup-queue';

// Teto por organização em cada rodada (mais antigos primeiro); o restante segue no ciclo seguinte.
const MAX_LEADS_PER_ORGANIZATION = 500;

/**
 * Varre leads elegíveis para follow-up e dispara o WhatsApp automático. Exportado à parte do
 * worker BullMQ (mesmo padrão de `runColdLeadsScan`) para permitir teste de integração direto,
 * sem esperar o cron.
 *
 * Contexto de RLS (B-10, handoff 13-para-08): só `Organization` (no allowlist de bypass,
 * `BYPASS_RLS_ALLOWED_MODELS` em src/lib/prisma.ts) é lida sob `bypassRls`; `Lead`, `Contact` e o
 * envio rodam DENTRO de `requestContext.run({ tenantId })`, uma organização por vez, com a RLS real
 * do tenant — mesmo padrão de `dailyExecutiveSummary.worker.ts`. Isto é pré-requisito para tirar
 * `Lead` do allowlist de bypass. Uma organização que falha não interrompe as demais e é reportada em
 * `failedOrganizationIds` (nada falha em silêncio); o job é idempotente e retoma no próximo ciclo.
 *
 * Histórico: antes do contexto de RLS, `prisma.lead.findMany` devolvia 0 linhas em produção (Lead
 * tem FORCE ROW LEVEL SECURITY) e o follow-up nunca disparava. ITEM-02: o contato nunca é lido por
 * JOIN sob bypass (`Contact` não está no allowlist) — é lido por tenant, abaixo.
 */
export async function runDailyFollowUpScan(): Promise<{
  eligible: number;
  sentCount: number;
  skippedOptOut: number;
  failedOrganizationIds: string[];
}> {
  logger.info('Iniciando job de follow-up diário do WhatsApp');

  const oneDayAgo = new Date(Date.now() - 1 * 24 * 60 * 60 * 1000);

  // `await` DENTRO do callback do run(): `PrismaPromise` é lazy e só executa ao ser aguardada — fora
  // do callback o AsyncLocalStorage já saiu de cena e a query rodaria sem tenant/bypass.
  const organizations = await requestContext.run({ bypassRls: true }, async () => {
    const rows = await prisma.organization.findMany({ select: { id: true } });
    return rows;
  });

  const leadsToFollowUp: Array<{
    id: string;
    contactId: string | null;
    organizationId: string;
  }> = [];
  const failedOrganizationIds: string[] = [];
  for (const { id: orgId } of organizations) {
    try {
      const orgLeads = await requestContext.run({ tenantId: orgId }, async () => {
        const rows = await prisma.lead.findMany({
          where: {
            organizationId: orgId,
            // Lead excluído (soft delete) nunca recebe contato automático.
            deletedAt: null,
            status: { in: ['Lead_Recebido', 'Qualificacao_SDR'] },
            lastInteraction: {
              lte: oneDayAgo,
            },
          },
          select: { id: true, contactId: true, organizationId: true },
          orderBy: { lastInteraction: 'asc' },
          take: MAX_LEADS_PER_ORGANIZATION,
        });
        return rows;
      });
      leadsToFollowUp.push(...orgLeads);
    } catch (err: any) {
      failedOrganizationIds.push(orgId);
      logger.error({ err, organizationId: orgId }, 'Falha ao varrer follow-ups da organização');
    }
  }

  let sentCount = 0;
  let skippedOptOut = 0;
  for (const lead of leadsToFollowUp) {
    if (!lead.contactId) continue;
    const { contactId, organizationId } = lead;

    try {
      await requestContext.run({ tenantId: organizationId }, async () => {
        // Motor OFICIAL de opt-out (B-13/§27), o mesmo da cadência: contato anonimizado/excluído,
        // flags do contato e dos leads vinculados e `OptOutRecord` (leadId/e-mail/telefone), tudo
        // com filtro por organização. Fail-closed: contato ausente neste tenant também bloqueia.
        // O `sendWhatsAppMessage` ainda repete a checagem por OptOutRecord no momento do envio
        // (defesa em profundidade, inclusive no consumer da fila).
        const optOut = await checkOptOutStatus(contactId, 'whatsapp', organizationId);
        if (optOut.blocked) {
          skippedOptOut++;
          logger.info(
            { leadId: lead.id, organizationId, code: optOut.code, matchedBy: optOut.matchedBy },
            'Follow-up de WhatsApp não enviado: opt-out/supressão do titular.',
          );
          return;
        }

        // Filtro de tenant EXPLÍCITO além da RLS: um lead cujo contactId aponte para contato de
        // outra organização nunca resolve telefone.
        const contact = await prisma.contact.findFirst({
          where: { id: contactId, organizationId, deletedAt: null },
        });
        const phone = contact?.whatsapp || contact?.phone;
        if (!phone) return;

        await sendWhatsAppMessage(
          organizationId,
          phone,
          `Olá! Tudo bem? Estou passando para dar continuidade ao nosso contato de alguns dias atrás. Faz sentido falarmos sobre a proposta essa semana?`,
          ['Sim, tenho interesse', 'Agora não'],
          {
            leadId: lead.id,
            // PEND-135: follow-up diário é envio proativo/automatizado — exige consentimento
            // opt-in do titular (Contact.customFields.whatsappOptIn), fail-closed sem ele.
            requireOptInConsent: true,
            // ONDA-022/P1-01b: follow-up automático respeita a janela comercial do destinatário
            // (o cron das 09h é horário do SERVIDOR — sem esta trava um lead no Acre (UTC-5)
            // receberia a mensagem às ~6h locais).
            enforceBusinessWindow: true,
          },
        );

        await prisma.lead.update({
          where: { id: lead.id, organizationId },
          data: {
            lastInteraction: new Date(),
          },
        });

        sentCount++;
      });
    } catch (err: any) {
      logger.warn({ err, leadId: lead.id }, 'Falha ao enviar follow-up de WhatsApp');
    }
  }

  logger.info(
    { eligible: leadsToFollowUp.length, sentCount, skippedOptOut, failedOrganizationIds },
    'Follow-up diário do WhatsApp concluído.',
  );
  return { eligible: leadsToFollowUp.length, sentCount, skippedOptOut, failedOrganizationIds };
}

export function createFollowUpWorker() {
  const followUpWorker = new Worker(
    FOLLOWUP_QUEUE_NAME,
    async () => {
      await runDailyFollowUpScan();
    },
    {
      connection: connection as ConnectionOptions,
      concurrency: 1,
    },
  );

  followUpWorker.on('failed', (job, err) => {
    logger.error({ err, jobId: job?.id }, 'Follow-up worker job falhou');
    if (!job || !isFinalAttempt(job.attemptsMade, job.opts.attempts)) return;
    void recordDeadLetter({
      queue: FOLLOWUP_QUEUE_NAME,
      jobId: job.id,
      jobName: job.name,
      attemptsMade: job.attemptsMade,
      error: err,
    });
  });

  followUpWorker.on('error', (err) => {
    logger.warn({ err }, 'FollowUp worker error suppressed (Redis offline)');
  });

  return followUpWorker;
}

export async function scheduleFollowUpJobs() {
  const queue = new Queue(FOLLOWUP_QUEUE_NAME, {
    connection: connection as ConnectionOptions,
    defaultJobOptions: SCHEDULER_SCAN_DEFAULTS,
  });
  registerQueueForMetrics(FOLLOWUP_QUEUE_NAME, queue);

  // Roda todo dia às 09:00 no fuso de Brasília — sem `tz` o pattern usa o fuso do processo
  // (geralmente UTC em container), o que dispararia às ~6h em SP e bloquearia TODOS os envios
  // na trava de janela do destinatário (ONDA-022/P1-01b).
  await queue.upsertJobScheduler(
    'daily-followups',
    { pattern: '0 9 * * *', tz: 'America/Sao_Paulo' },
    {
      name: 'daily-followups',
      data: {},
    },
  );

  logger.info('Follow-up jobs scheduled (cron: 0 9 * * *)');
}
