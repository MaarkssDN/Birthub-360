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

// FIX-QUERY-INDICES-4-20261215 (Cora 16): teto por rodada da varredura diária. Antes a
// descoberta cross-tenant carregava TODOS os leads elegíveis (linha inteira, sem ordem, sem
// teto) — memória e tempo de rodada sem limite. Com orderBy lastInteraction asc, id asc, o
// teto processa os mais antigos primeiro e o restante entra na próxima rodada (o envio
// atualiza lastInteraction, então há progresso garantido, sem lead adiado indefinidamente).
const MAX_LEADS_PER_FOLLOWUP_SCAN = 500;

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

  const leadsToFollowUp = await requestContext.run({ bypassRls: true }, () =>
    prisma.lead.findMany({
      where: {
        // Lead excluído (soft delete) nunca recebe contato automático.
        deletedAt: null,
        status: { in: ['Lead_Recebido', 'Qualificacao_SDR'] },
        lastInteraction: {
          lte: oneDayAgo,
        },
      },
      // Select mínimo: a varredura só usa id/contactId/organizationId — nada de carregar a
      // linha inteira do lead (customFields etc.) sob bypass cross-tenant.
      select: { id: true, contactId: true, organizationId: true },
      orderBy: [{ lastInteraction: 'asc' }, { id: 'asc' }],
      take: MAX_LEADS_PER_FOLLOWUP_SCAN,
    }),
  );

  let sentCount = 0;
  let skippedOptOut = 0;
  // Cache por rodada (org:contato): vários leads do mesmo contato não repetem a checagem de
  // opt-out nem a leitura do telefone. A ordem opt-out → telefone é preservada no primeiro
  // lead do contato; os demais reusam o resultado desta rodada (snapshot da rodada — o
  // sendWhatsAppMessage ainda re-checa OptOutRecord no envio, defesa em profundidade).
  const contactResolutionCache = new Map<
    string,
    { blocked: boolean; code?: string | null; matchedBy?: string | null; phone?: string | null }
  >();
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
        const cacheKey = `${organizationId}:${contactId}`;
        let resolution = contactResolutionCache.get(cacheKey);
        if (!resolution) {
          const optOut = await checkOptOutStatus(contactId, 'whatsapp', organizationId);
          if (optOut.blocked) {
            resolution = { blocked: true, code: optOut.code, matchedBy: optOut.matchedBy };
          } else {
            // Filtro de tenant EXPLÍCITO além da RLS: um lead cujo contactId aponte para contato
            // de outra organização nunca resolve telefone. Select mínimo (só os telefones).
            const contact = await prisma.contact.findFirst({
              where: { id: contactId, organizationId, deletedAt: null },
              select: { whatsapp: true, phone: true },
            });
            resolution = { blocked: false, phone: contact?.whatsapp || contact?.phone };
          }
          contactResolutionCache.set(cacheKey, resolution);
        }
        if (resolution.blocked) {
          skippedOptOut++;
          logger.info(
            { leadId: lead.id, organizationId, code: resolution.code, matchedBy: resolution.matchedBy },
            'Follow-up de WhatsApp não enviado: opt-out/supressão do titular.',
          );
          return;
        }

        const phone = resolution.phone;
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
    { eligible: leadsToFollowUp.length, sentCount, skippedOptOut },
    'Follow-up diário do WhatsApp concluído.',
  );
  return { eligible: leadsToFollowUp.length, sentCount, skippedOptOut };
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
