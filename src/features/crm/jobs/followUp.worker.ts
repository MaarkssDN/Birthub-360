import type { Prisma } from '@prisma/client';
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
 * A14 ID163 (decisão Ravi 40, 2026-12-31): teto de 500 envios bem-sucedidos por organização e
 * rodada, mais antigos primeiro. Lead inelegível (sem contato, opt-out, sem telefone, organização
 * divergente), bloqueio por consentimento/janela e falha de envio NÃO consomem o teto nem
 * bloqueiam os seguintes (anti-starvation) — a varredura pagina por cursor composto
 * `(lastInteraction, id)` até completar o teto ou esgotar a organização. Sem teto secundário de
 * examinados: cada lead é examinado no máximo uma vez por rodada (cursor + dedup por id) e o
 * processamento é streaming por página, sem acumular lista cross-tenant em memória.
 */
export const MAX_PROCESSABLE_LEADS_PER_ORGANIZATION = 500;

const DEFAULT_PAGE_SIZE = 100;

export interface FollowUpScanOptions {
  /** Só reduz o teto (testes); valores acima de 500 são limitados ao teto da decisão. */
  maxProcessablePerOrganization?: number;
  /** Tamanho da página interna do cursor (detalhe de implementação, não contrato). */
  pageSize?: number;
}

export interface FollowUpScanResult {
  /** Total real de leads elegíveis nas organizações varridas com sucesso (nunca o valor do teto). */
  eligible: number;
  /** Leads únicos examinados nesta rodada (todas as organizações). */
  processed: number;
  sentCount: number;
  skippedOptOut: number;
  skippedNoContact: number;
  skippedNoPhone: number;
  skippedNoConsent: number;
  skippedWindow: number;
  skippedOrgMismatch: number;
  optOutCheckFailed: number;
  leadFailures: number;
  failedOrganizationIds: string[];
}

function boundedPositiveInt(value: number | undefined, fallback: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 1) return fallback;
  return Math.min(Math.floor(value), max);
}

/**
 * Normalização de IDs na fronteira: trim, descarta vazio/não-string, dedup preservando a primeira
 * ocorrência e a ordem. Sem lowercase — cuid é case-sensitive e 'org-a' não funde com 'org-A'.
 */
function normalizeOrganizationIds(rows: Array<{ id: unknown }>): string[] {
  const seen = new Set<string>();
  const ids: string[] = [];
  for (const row of rows) {
    if (typeof row?.id !== 'string') continue;
    const id = row.id.trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
  }
  return ids;
}

type SendBlockReason = 'opt-out' | 'no-consent' | 'window' | null;

/**
 * `sendWhatsAppMessage` sinaliza os gates de domínio (opt-out, opt-in PEND-135 e janela comercial
 * ONDA-022) lançando AppError 409 com mensagem própria — é o único sinal disponível sem mudar o
 * contrato do serviço de envio neste recorte. Bloqueio de gate não é falha de envio e não consome
 * o teto; qualquer outro erro conta como `leadFailures`.
 */
function classifySendBlock(err: unknown): SendBlockReason {
  // Gate de domínio é AppError 409; substring sozinha mascara falha de infra
  // (ex.: 503 de configuração Evolution citando "opt-out (STOP)") como opt-out.
  const statusCode = (err as { statusCode?: unknown } | null)?.statusCode;
  if (statusCode !== 409) return null;
  const message = err instanceof Error ? err.message : '';
  if (message.includes('consentimento opt-in')) return 'no-consent';
  if (message.includes('horário comercial')) return 'window';
  if (message.includes('opt-out')) return 'opt-out';
  return null;
}

/**
 * Varre leads elegíveis para follow-up e dispara o WhatsApp automático. Exportado à parte do
 * worker BullMQ (mesmo padrão de `runColdLeadsScan`) para permitir teste de integração direto,
 * sem esperar o cron.
 *
 * Contexto de RLS (B-10/A14 ID163): só `Organization` (no allowlist de bypass,
 * `BYPASS_RLS_ALLOWED_MODELS` em src/lib/prisma.ts) é lida sob `bypassRls`; `Lead`, `Contact` e o
 * envio rodam DENTRO de `requestContext.run({ tenantId })`, uma organização por vez, com a RLS real
 * do tenant — mesmo padrão de `dailyExecutiveSummary.worker.ts`. Isto é pré-requisito para tirar
 * `Lead` do allowlist de bypass. Uma organização que falha não interrompe as demais e é reportada em
 * `failedOrganizationIds` (nada falha em silêncio); falha ao enumerar `Organization` propaga o erro
 * e nenhum envio acontece (fail-closed).
 *
 * Organization suspensa/excluída: o schema vigente não tem campo de status/`deletedAt`/suspensão em
 * `Organization` (conferido na base deste veículo) — nenhum campo foi inventado e nenhum filtro é
 * declarado aqui. Fechar esse item exige justificativa do dono de domínio ou mudança de schema em
 * veículo separado (decisão Ravi pendente, registrada no PR).
 *
 * Histórico: antes do contexto de RLS, `prisma.lead.findMany` devolvia 0 linhas em produção (Lead
 * tem FORCE ROW LEVEL SECURITY) e o follow-up nunca disparava. ITEM-02: o contato nunca é lido por
 * JOIN sob bypass (`Contact` não está no allowlist) — é lido por tenant, abaixo.
 */
export async function runDailyFollowUpScan(
  options: FollowUpScanOptions = {},
): Promise<FollowUpScanResult> {
  logger.info('Iniciando job de follow-up diário do WhatsApp');

  const maxPerOrganization = boundedPositiveInt(
    options.maxProcessablePerOrganization,
    MAX_PROCESSABLE_LEADS_PER_ORGANIZATION,
    MAX_PROCESSABLE_LEADS_PER_ORGANIZATION,
  );
  const pageSize = boundedPositiveInt(options.pageSize, DEFAULT_PAGE_SIZE, DEFAULT_PAGE_SIZE);
  const oneDayAgo = new Date(Date.now() - 1 * 24 * 60 * 60 * 1000);

  // `await` DENTRO do callback do run(): `PrismaPromise` é lazy e só executa ao ser aguardada — fora
  // do callback o AsyncLocalStorage já saiu de cena e a query rodaria sem tenant/bypass.
  const organizationRows = await requestContext.run({ bypassRls: true }, async () => {
    const rows = await prisma.organization.findMany({ select: { id: true } });
    return rows;
  });
  const organizationIds = normalizeOrganizationIds(organizationRows);

  const result: FollowUpScanResult = {
    eligible: 0,
    processed: 0,
    sentCount: 0,
    skippedOptOut: 0,
    skippedNoContact: 0,
    skippedNoPhone: 0,
    skippedNoConsent: 0,
    skippedWindow: 0,
    skippedOrgMismatch: 0,
    optOutCheckFailed: 0,
    leadFailures: 0,
    failedOrganizationIds: [],
  };
  const failedSeen = new Set<string>();

  for (const orgId of organizationIds) {
    try {
      const orgEligible = await requestContext.run({ tenantId: orgId }, async () => {
        const baseWhere: Prisma.LeadWhereInput = {
          organizationId: orgId,
          // Lead excluído (soft delete) nunca recebe contato automático.
          deletedAt: null,
          status: { in: ['Lead_Recebido', 'Qualificacao_SDR'] },
          lastInteraction: { lte: oneDayAgo },
        };
        // Total real da organização, independente do teto (eligible nunca é o valor truncado).
        const eligibleCount = await prisma.lead.count({ where: baseWhere });

        let sentInOrganization = 0;
        let cursor: { lastInteraction: Date; id: string } | null = null;
        const seenLeadIds = new Set<string>();

        while (sentInOrganization < maxPerOrganization) {
          const page: Array<{
            id: string;
            contactId: string | null;
            organizationId: string;
            lastInteraction: Date | null;
          }> = await prisma.lead.findMany({
            where: {
              ...baseWhere,
              ...(cursor
                ? {
                    OR: [
                      { lastInteraction: { gt: cursor.lastInteraction } },
                      {
                        lastInteraction: { equals: cursor.lastInteraction },
                        id: { gt: cursor.id },
                      },
                    ],
                  }
                : {}),
            },
            select: { id: true, contactId: true, organizationId: true, lastInteraction: true },
            orderBy: [{ lastInteraction: 'asc' }, { id: 'asc' }],
            take: pageSize,
          });
          if (page.length === 0) break;

          const lastRow: (typeof page)[number] = page[page.length - 1];
          const nextCursor: { lastInteraction: Date; id: string } | null =
            lastRow.lastInteraction instanceof Date
              ? { lastInteraction: lastRow.lastInteraction, id: lastRow.id }
              : null;
          // Página repetida sem avanço de cursor (sobreposição anômala): parar em vez de
          // reprocessar/reenviar em loop. O dedup por id abaixo cobre a sobreposição parcial.
          if (
            cursor &&
            nextCursor &&
            nextCursor.id === cursor.id &&
            nextCursor.lastInteraction.getTime() === cursor.lastInteraction.getTime()
          ) {
            result.leadFailures++;
            logger.warn(
              { organizationId: orgId, code: 'CURSOR_NOT_ADVANCING' },
              'Follow-up de WhatsApp: página repetida sem avanço de cursor; varredura da organização interrompida.',
            );
            break;
          }
          cursor = nextCursor;

          for (const lead of page) {
            if (sentInOrganization >= maxPerOrganization) break;
            if (seenLeadIds.has(lead.id)) continue;
            seenLeadIds.add(lead.id);
            result.processed++;

            if (!lead.contactId) {
              result.skippedNoContact++;
              continue;
            }
            // Fail-closed: lead de outra organização nunca é processado sob este tenant.
            if (lead.organizationId !== orgId) {
              result.skippedOrgMismatch++;
              logger.warn(
                { leadId: lead.id, organizationId: orgId, code: 'ORG_MISMATCH' },
                'Follow-up de WhatsApp não enviado: lead pertence a outra organização.',
              );
              continue;
            }
            const { contactId } = lead;

            let optOut: Awaited<ReturnType<typeof checkOptOutStatus>>;
            try {
              // Motor OFICIAL de opt-out (B-13/§27), o mesmo da cadência: contato
              // anonimizado/excluído, flags do contato e dos leads vinculados e `OptOutRecord`
              // (leadId/e-mail/telefone), tudo com filtro por organização. Fail-closed: contato
              // ausente neste tenant também bloqueia. O `sendWhatsAppMessage` ainda repete a
              // checagem por OptOutRecord no momento do envio (defesa em profundidade).
              optOut = await checkOptOutStatus(contactId, 'whatsapp', orgId);
            } catch {
              // Erro de checagem = não envia (fail-closed), contador próprio, sem derrubar a org.
              result.optOutCheckFailed++;
              logger.warn(
                { leadId: lead.id, organizationId: orgId, code: 'OPT_OUT_CHECK_FAILED' },
                'Follow-up de WhatsApp não enviado: falha ao verificar opt-out.',
              );
              continue;
            }
            if (optOut.blocked) {
              result.skippedOptOut++;
              logger.info(
                {
                  leadId: lead.id,
                  organizationId: orgId,
                  code: optOut.code,
                  matchedBy: optOut.matchedBy,
                },
                'Follow-up de WhatsApp não enviado: opt-out/supressão do titular.',
              );
              continue;
            }

            // Filtro de tenant EXPLÍCITO além da RLS: um lead cujo contactId aponte para contato
            // de outra organização nunca resolve telefone. Select mínimo (sem PII além do canal).
            const contact = await prisma.contact.findFirst({
              where: { id: contactId, organizationId: orgId, deletedAt: null },
              select: { whatsapp: true, phone: true },
            });
            const phone = contact?.whatsapp?.trim() || contact?.phone?.trim() || null;
            if (!phone) {
              result.skippedNoPhone++;
              continue;
            }

            try {
              await sendWhatsAppMessage(
                orgId,
                phone,
                `Olá! Tudo bem? Estou passando para dar continuidade ao nosso contato de alguns dias atrás. Faz sentido falarmos sobre a proposta essa semana?`,
                ['Sim, tenho interesse', 'Agora não'],
                {
                  leadId: lead.id,
                  // PEND-135: follow-up diário é envio proativo/automatizado — exige consentimento
                  // opt-in do titular (Contact.customFields.whatsappOptIn), fail-closed sem ele.
                  requireOptInConsent: true,
                  // ONDA-022/P1-01b: follow-up automático respeita a janela comercial do
                  // destinatário (o cron das 09h é horário do SERVIDOR — sem esta trava um lead no
                  // Acre (UTC-5) receberia a mensagem às ~6h locais).
                  enforceBusinessWindow: true,
                },
              );
            } catch (err) {
              const block = classifySendBlock(err);
              if (block === 'no-consent') result.skippedNoConsent++;
              else if (block === 'window') result.skippedWindow++;
              else if (block === 'opt-out') result.skippedOptOut++;
              else result.leadFailures++;
              logger.warn(
                {
                  leadId: lead.id,
                  organizationId: orgId,
                  code: block
                    ? `SEND_BLOCKED_${block.toUpperCase().replace('-', '_')}`
                    : 'SEND_FAILED',
                },
                'Follow-up de WhatsApp não enviado.',
              );
              continue;
            }

            // Envio aceito conta mesmo se o update falhar (nunca subcontar). Sem chave de
            // idempotência lead+dia neste recorte (decisão Ravi pendente): se o update falhar, o
            // lead segue elegível no ciclo seguinte — registrado em leadFailures, sem mascarar.
            sentInOrganization++;
            result.sentCount++;
            try {
              await prisma.lead.update({
                where: { id: lead.id, organizationId: orgId },
                data: { lastInteraction: new Date() },
              });
            } catch {
              result.leadFailures++;
              logger.warn(
                { leadId: lead.id, organizationId: orgId, code: 'UPDATE_AFTER_SEND_FAILED' },
                'Follow-up de WhatsApp enviado, mas lastInteraction não foi atualizado.',
              );
            }
          }

          if (page.length < pageSize) break;
        }

        return eligibleCount;
      });
      result.eligible += orgEligible;
    } catch {
      if (!failedSeen.has(orgId)) {
        failedSeen.add(orgId);
        result.failedOrganizationIds.push(orgId);
      }
      logger.error(
        { organizationId: orgId, code: 'ORG_SCAN_FAILED' },
        'Falha ao varrer follow-ups da organização',
      );
    }
  }

  logger.info({ ...result }, 'Follow-up diário do WhatsApp concluído.');
  return result;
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
