import type { LeadStatus } from '@prisma/client';
import { type ConnectionOptions, Queue, Worker } from 'bullmq';
import { requestContext } from '../../../lib/async-context.js';
import { logger } from '../../../lib/logger.js';
import { prisma } from '../../../lib/prisma.js';
import { isFinalAttempt, recordDeadLetter } from '../../../lib/queue/deadLetter.js';
import { registerQueueForMetrics } from '../../../lib/queue/metrics.js';
import { connection } from '../../../lib/queue/redis.js';
import { LANDING_LEAD_SOURCE } from '../../../shared/contracts/publicLead.constants.js';
import {
  ANONYMIZED_CONTACT_NAME,
  eraseDataSubject,
} from '../../../shared/services/dataSubjectErasure.service.js';

export const LANDING_LEAD_RETENTION_QUEUE_NAME = 'landing-lead-retention-queue';

/**
 * Sweep de retenção dos leads da landing (handoff
 * `.agents/handoffs/21-para-01-retencao-leads-landing-lgpd.md`, decisão do Marcelo em
 * 2026-11-11 registrada em `docs/lgpd/consentimento-lead.md` §3.4): leads
 * `source='landing_360'` retidos por **90 dias sem avanço**, com destino
 * anonimização/exclusão via `eraseDataSubject` (que já grava `OptOutRecord` de
 * supressão antes de destruir os identificadores — B-13).
 *
 * Critério conservador adotado (documentado no handoff): o prazo alternativo
 * "duração da demonstração + 30 dias" NÃO se aplica porque não existe campo de
 * "demo agendada em" no model `Lead` (verificado em prisma/schema.prisma —
 * `customFields` da landing só carrega equipe/origem/finalidade). "Sem avanço"
 * é implementado como `status = 'Lead_Recebido'` (status inicial do funil —
 * qualquer progressão muda o status) + `updatedAt <= 90d`, o mesmo relógio do
 * worker `autoAnonymizeDisqualified`: qualquer toque no registro adia a
 * anonimização, nunca a antecipa.
 *
 * Guarda adicional de segurança: `eraseDataSubject` anonimiza o CONTATO
 * inteiro (todos os leads/touchpoints do titular), não só o lead da landing.
 * Por isso o sweep pula o titular quando ele tem OUTRO lead em andamento
 * (status não-terminal atualizado dentro dos 90 dias) — a regra de retenção
 * mira o lead de demonstração abandonado, não uma relação comercial ativa.
 */
const RETENTION_DAYS = 90;
const BATCH_SIZE = 100;

// Status terminais/não-comerciais: um lead neles não conta como "em andamento"
// para a guarda de contato ativo (espelha o conjunto usado em relatórios de
// funil — mantido local de propósito, este worker não deve importar do CRM).
const NON_ACTIVE_STATUSES: LeadStatus[] = [
  'Lead_Desqualificado',
  'Negocios_Perdidos',
  'Negocios_Ganhos',
];

export interface LandingLeadRetentionSweepResult {
  anonymizedCount: number;
  /** Organizações cujo sweep falhou (logado); as demais seguem normalmente. */
  failedOrganizations: number;
}

export async function runLandingLeadRetentionSweep(): Promise<LandingLeadRetentionSweepResult> {
  logger.info('Iniciando sweep de retenção de leads da landing (> 90 dias sem avanço)');

  try {
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - RETENTION_DAYS);

    // Descoberta cross-tenant SOMENTE sobre `Organization` (está no allowlist,
    // `BYPASS_RLS_ALLOWED_MODELS`) — mesmo padrão de `dailyExecutiveSummary.worker.ts` e
    // `bitrixExtractionPurge.worker.ts`. `Lead` NUNCA é lido sob bypass aqui (handoff
    // `.agents/handoffs/onda-dem-20261211/13-para-40-lead-bypass-landingLeadRetention.md`,
    // B-10): cada tenant lista os próprios leads elegíveis sob RLS real.
    const organizations = await requestContext.run({ bypassRls: true }, async () =>
      prisma.organization.findMany({ select: { id: true } }),
    );

    let anonymizedCount = 0;
    let failedOrganizations = 0;
    const failures: unknown[] = [];
    for (const { id: organizationId } of organizations) {
      try {
        anonymizedCount += await requestContext.run({ tenantId: organizationId }, () =>
          sweepOrganization(organizationId, cutoff),
        );
      } catch (err: any) {
        // Falha em uma organização não aborta as demais.
        failedOrganizations++;
        failures.push(err);
        logger.error(
          { err, organizationId },
          'Falha no sweep de retenção de leads da landing para a organização',
        );
      }
    }

    logger.info(
      { anonymizedCount, failedOrganizations },
      'Sweep de retenção de leads da landing concluído',
    );
    // Todas as organizações falharam = falha do job (retry/DLQ), nunca sucesso com zero.
    if (failures.length > 0 && failedOrganizations === organizations.length) {
      throw failures[0];
    }
    return { anonymizedCount, failedOrganizations };
  } catch (err: any) {
    logger.error({ err }, 'Erro ao executar sweep de retenção de leads da landing');
    throw err;
  }
}

/**
 * Roda DENTRO de `requestContext.run({ tenantId: organizationId })`: toda leitura de `Lead`/
 * `Contact` passa pela RLS do tenant. O filtro explícito por `organizationId` é defesa em
 * profundidade (a RLS já restringe). O lote (`BATCH_SIZE`) passa a valer por organização, para
 * o backlog de um tenant não impedir o sweep dos outros.
 */
async function sweepOrganization(organizationId: string, cutoff: Date): Promise<number> {
  const eligibleLeads = await prisma.lead.findMany({
    where: {
      organizationId,
      source: LANDING_LEAD_SOURCE,
      status: 'Lead_Recebido',
      deletedAt: null,
      updatedAt: { lte: cutoff },
    },
    select: {
      id: true,
      contactId: true,
    },
    orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
    take: BATCH_SIZE,
  });

  let anonymizedCount = 0;
  const seenContacts = new Set<string>();
  for (const lead of eligibleLeads) {
    if (!lead.contactId) continue;
    const { contactId } = lead;
    // Vários leads do mesmo titular: anonimizar uma vez, contar uma vez.
    if (seenContacts.has(contactId)) continue;
    seenContacts.add(contactId);

    const contact = await prisma.contact.findFirst({
      where: { id: contactId, organizationId, deletedAt: null },
      select: { id: true, name: true },
    });
    if (!contact) continue;

    // Já anonimizado por uma rodada anterior (deste ou do sweep de
    // desqualificados) — `eraseDataSubject` também é idempotente, mas
    // evitar a chamada economiza a transação inteira.
    if (contact.name === ANONYMIZED_CONTACT_NAME) continue;

    // Guarda de relacionamento ativo: se o titular tem outro lead em
    // andamento (não-terminal, tocado dentro da janela de retenção), a
    // anonimização do contato inteiro seria destrutiva demais — pular.
    const activeOtherLead = await prisma.lead.findFirst({
      where: {
        organizationId,
        contactId,
        deletedAt: null,
        id: { not: lead.id },
        status: { notIn: NON_ACTIVE_STATUSES },
        updatedAt: { gt: cutoff },
      },
      select: { id: true },
    });
    if (activeOtherLead) continue;

    await eraseDataSubject({ organizationId, contactId });
    anonymizedCount++;
  }

  return anonymizedCount;
}

export function createLandingLeadRetentionWorker() {
  const worker = new Worker(
    LANDING_LEAD_RETENTION_QUEUE_NAME,
    async (_job) => runLandingLeadRetentionSweep(),
    {
      connection: connection as ConnectionOptions,
    },
  );

  worker.on('failed', (job, err) => {
    logger.error({ err, jobId: job?.id }, 'Landing lead retention worker job falhou');
    if (!job || !isFinalAttempt(job.attemptsMade, job.opts.attempts)) return;
    void recordDeadLetter({
      queue: LANDING_LEAD_RETENTION_QUEUE_NAME,
      jobId: job.id,
      jobName: job.name,
      attemptsMade: job.attemptsMade,
      error: err,
    });
  });

  worker.on('error', (err) => {
    logger.warn(
      { message: err.message },
      'LandingLeadRetention worker error suppressed (Redis offline)',
    );
  });

  return worker;
}

export async function scheduleLandingLeadRetentionJob() {
  if (!connection) return;
  const queue = new Queue(LANDING_LEAD_RETENTION_QUEUE_NAME, {
    connection: connection as ConnectionOptions,
  });
  registerQueueForMetrics(LANDING_LEAD_RETENTION_QUEUE_NAME, queue);
  // BullMQ v6: agendamento recorrente exige `upsertJobScheduler` (idempotente pelo id).
  // 04:15 — depois do auto-anonymize das 03:00, janela distinta para não
  // disputar o mesmo batch de anonimizações no mesmo minuto.
  await queue.upsertJobScheduler(
    'landing-lead-retention-daily',
    { pattern: '15 4 * * *' },
    { name: 'landing-lead-retention-sweep', data: {} },
  );
}
