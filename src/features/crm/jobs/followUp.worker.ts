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

/**
 * Teto de leads por lote da varredura (Cora 16, P1-1): a descoberta cross-tenant
 * pagina por keyset (lastInteraction, id) em vez de materializar todos os
 * elegíveis de uma vez. O lote casa com o índice parcial de scanner
 * `Lead_followup_scan_idx` (migration 20261212220000_lead_scanner_indexes):
 * mudar o conjunto de status abaixo exige atualizar o predicado do índice.
 */
export const FOLLOWUP_SCAN_BATCH_SIZE = 200;
const FOLLOWUP_ELIGIBLE_STATUSES = ['Lead_Recebido', 'Qualificacao_SDR'] as const;

/**
 * Varre leads elegíveis para follow-up e dispara o WhatsApp automático. Exportado à parte do
 * worker BullMQ (mesmo padrão de `runColdLeadsScan`) para permitir teste de integração direto,
 * sem esperar o cron.
 *
 * Descoberta cross-tenant: nenhum organizationId conhecido ainda, então precisa do bypass de RLS
 * (só liberado para o model Lead — ver comentário em src/lib/prisma.ts). Achado real, não teórico:
 * antes desta correção, `prisma.lead.findMany` sem nenhum `requestContext.run` sempre devolvia 0
 * linhas em produção (Lead tem FORCE ROW LEVEL SECURITY) — o follow-up automático nunca disparava
 * para ninguém, silenciosamente. A partir daqui, cada lead é processado com o tenant real
 * escopado — nunca com bypass.
 *
 * ITEM-02 (remediação de dívida técnica P0): a descoberta cross-tenant NÃO usa mais
 * `include: { contact: true }` dentro do bloco de bypass — isso gerava um JOIN contra `Contact`
 * (dado pessoal do lead), e `Contact` deliberadamente NÃO está no allowlist de bypass
 * (`BYPASS_RLS_ALLOWED_MODELS`, src/lib/prisma.ts) por ser uma das tabelas mais sensíveis do
 * produto. Com a RLS de `Contact` fechada para bypass (migration
 * 20260825120000_scope_rls_bypass_to_bootstrap_allowlist), esse JOIN cross-tenant sob bypass
 * sempre devolvia `contact: null`/zero linhas — o follow-up automático parava de encontrar
 * telefone de novo, silenciosamente. O contato agora é lido abaixo, DEPOIS de resolver o tenant de
 * cada lead (dentro do próprio `requestContext.run({ tenantId })`, RLS real de tenant, sem
 * bypass) — `Lead` segue sendo a única leitura cross-tenant sob bypass, exatamente como antes.
 */
export async function runDailyFollowUpScan(): Promise<{
  eligible: number;
  sentCount: number;
  skippedOptOut: number;
}> {
  logger.info('Iniciando job de follow-up diário do WhatsApp');

  const oneDayAgo = new Date(Date.now() - 1 * 24 * 60 * 60 * 1000);

  let eligible = 0;
  let sentCount = 0;
  let skippedOptOut = 0;
  // Keyset (lastInteraction, id): o cursor avança pelo valor lido no lote,
  // mesmo para lead bloqueado por opt-out ou sem telefone (que continua
  // elegível amanhã, mas não prende os lotes de hoje nem é revisitado nesta
  // execução). Lead que entra na janela durante a varredura com
  // lastInteraction anterior ao cursor fica para o próximo dia.
  let cursor: { lastInteraction: Date; id: string } | null = null;
  for (;;) {
    // nosemgrep: birthub.no-bypass-rls-outside-allowlist -- categoria B (worker cross-tenant) | model Lead (BYPASS_RLS_ALLOWED_MODELS) | scanner diario sem tenant previo: descoberta keyset com select enxuto (id/organizationId/contactId/lastInteraction), deletedAt+status+cutoff; todo o trabalho por lead roda depois em run({ tenantId }) com opt-out fail-closed | dono 16 Cora + 13 Nilo/99 Vito | revisao 2027-03-14 (prazo categoria B do plano PR-C)
    const leadsToFollowUp = await requestContext.run({ bypassRls: true }, () =>
      prisma.lead.findMany({
        where: {
          // Lead excluído (soft delete) nunca recebe contato automático.
          deletedAt: null,
          status: { in: [...FOLLOWUP_ELIGIBLE_STATUSES] },
          lastInteraction: {
            lte: oneDayAgo,
          },
          ...(cursor
            ? {
                OR: [
                  { lastInteraction: { gt: cursor.lastInteraction } },
                  { lastInteraction: cursor.lastInteraction, id: { gt: cursor.id } },
                ],
              }
            : {}),
        },
        select: { id: true, organizationId: true, contactId: true, lastInteraction: true },
        orderBy: [{ lastInteraction: 'asc' }, { id: 'asc' }],
        take: FOLLOWUP_SCAN_BATCH_SIZE,
      }),
    );
    if (leadsToFollowUp.length === 0) break;
    eligible += leadsToFollowUp.length;
    const lastInBatch = leadsToFollowUp[leadsToFollowUp.length - 1];
    // O filtro `lte` garante lastInteraction não-nulo nas linhas lidas; o
    // guard só satisfaz o tipo (Date | null) sem inventar cursor — sem
    // cursor válido o lote ainda é processado e a varredura encerra abaixo.
    if (lastInBatch.lastInteraction) {
      cursor = { lastInteraction: lastInBatch.lastInteraction, id: lastInBatch.id };
    }

    for (const lead of leadsToFollowUp) {
      if (!lead.contactId || !lead.organizationId) continue;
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
    if (leadsToFollowUp.length < FOLLOWUP_SCAN_BATCH_SIZE || !lastInBatch.lastInteraction) break;
  }

  logger.info({ eligible, sentCount, skippedOptOut }, 'Follow-up diário do WhatsApp concluído.');
  return { eligible, sentCount, skippedOptOut };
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
