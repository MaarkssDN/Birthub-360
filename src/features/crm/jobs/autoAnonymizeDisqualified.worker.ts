import { type ConnectionOptions, Queue, Worker } from 'bullmq';
import { requestContext } from '../../../lib/async-context.js';
import { logger } from '../../../lib/logger.js';
import { prisma } from '../../../lib/prisma.js';
import { isFinalAttempt, recordDeadLetter } from '../../../lib/queue/deadLetter.js';
import { registerQueueForMetrics } from '../../../lib/queue/metrics.js';
import { connection } from '../../../lib/queue/redis.js';
import {
  ANONYMIZED_CONTACT_NAME,
  eraseDataSubject,
} from '../../../shared/services/dataSubjectErasure.service.js';

export const AUTO_ANONYMIZE_QUEUE_NAME = 'auto-anonymize-disqualified-queue';

// Máximo de leads processados por organização em cada rodada (antes era 100 no total, somando
// todas as organizações).
const MAX_LEADS_PER_ORGANIZATION = 100;

export interface AutoAnonymizeSweepResult {
  anonymizedCount: number;
  // Organizações cuja varredura falhou nesta rodada. Uma falha não interrompe as demais; quem ficou
  // de fora volta a ser elegível na próxima rodada (o job é idempotente).
  failedOrganizationIds: string[];
}

// SEC-007 (Sprint 01/Onda 13): extraído do processor do Worker para ser testável sem precisar de
// Redis/BullMQ real — o worker.ts abaixo só chama esta função. `eraseDataSubject` (que esta função
// chama por lead elegível) já é idempotente por si só (ver `tests/integration/lgpd-erasure-cross-
// tenant.test.ts`), e a checagem de "contato já anonimizado" abaixo impede a segunda rodada de
// reprocessar quem a primeira já tratou (ver tests/integration/auto-anonymize-sweep-idempotency).
//
// Histórico do contexto de RLS:
// - SEC-007: a função não abria contexto de RLS nenhum. Fora de uma requisição HTTP, a policy de
//   `Lead` negava toda linha em silêncio e o worker nunca anonimizou nada em produção.
// - ITEM-02: a checagem "contato ainda não anonimizado" saiu da query cross-tenant (o JOIN com
//   `Contact` sob bypass sempre voltava vazio, porque `Contact` não está no allowlist de bypass) e
//   passou a rodar dentro do tenant de cada lead.
// - DEM-20261211 / B-10 (handoff 13-para-08): a descoberta deixou de ler `Lead` sob bypass. Agora
//   só `Organization` (já no allowlist, `BYPASS_RLS_ALLOWED_MODELS` em src/lib/prisma.ts) é lida
//   sob bypass; `Lead` e `Contact` são lidos dentro de `requestContext.run({ tenantId })`, com a RLS
//   real do tenant, uma organização por vez. Mesmo padrão de `dailyExecutiveSummary.worker.ts`.
//   Isto é pré-requisito para tirar `Lead` do allowlist de bypass.
export async function runAutoAnonymizeSweep(): Promise<AutoAnonymizeSweepResult> {
  logger.info('Iniciando rotina de anonimização de leads desqualificados há > 90 dias');

  const ninetyDaysAgo = new Date();
  ninetyDaysAgo.setDate(ninetyDaysAgo.getDate() - 90);

  let organizations: Array<{ id: string }>;
  try {
    // IMPORTANTE: a query é disparada (await/then) DENTRO do callback do run(). PrismaPromise é
    // lazy e só enxerga o AsyncLocalStorage corrente quando é consumida (ver async-context.ts).
    organizations = await requestContext.run({ bypassRls: true }, () =>
      prisma.organization.findMany({ select: { id: true } }),
    );
  } catch (err: any) {
    logger.error({ err }, 'Erro ao listar organizações para a anonimização automática');
    throw err;
  }

  let anonymizedCount = 0;
  const failedOrganizationIds: string[] = [];

  for (const { id: organizationId } of organizations) {
    try {
      anonymizedCount += await requestContext.run({ tenantId: organizationId }, async () => {
        const leads = await prisma.lead.findMany({
          where: {
            organizationId,
            status: { in: ['Negocios_Perdidos'] },
            updatedAt: { lte: ninetyDaysAgo },
          },
          select: { id: true, contactId: true },
          // FIX-QUERY-INDICES-3-20261215 (Cora 16): ordem estável obrigatória com `take` —
          // sem orderBy, quais leads entram no teto de 100/rodada era ordem não especificada
          // do banco (um lead elegível podia ser adiado indefinidamente atrás de outros).
          // Mais antigos primeiro (updatedAt asc), desempate determinístico por id.
          orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
          take: MAX_LEADS_PER_ORGANIZATION,
        });

        // FIX-QUERY-INDICES-3-20261215: antes era 1 contact.findFirst POR lead (N+1) e um
        // mesmo contato com vários leads desqualificados era checado/apagado repetidamente.
        // Agora: contatos únicos, 1 findMany em lote para os já anonimizados, erase 1×/contato.
        const contactIds = Array.from(
          new Set(
            leads
              .map((lead) => lead.contactId)
              .filter((contactId): contactId is string => contactId !== null),
          ),
        );
        if (contactIds.length === 0) return 0;

        const alreadyAnonymized = await prisma.contact.findMany({
          where: {
            id: { in: contactIds },
            organizationId,
            name: ANONYMIZED_CONTACT_NAME,
          },
          select: { id: true },
        });
        const anonymizedIds = new Set(alreadyAnonymized.map((contact) => contact.id));

        let anonymizedInOrganization = 0;
        for (const contactId of contactIds) {
          if (anonymizedIds.has(contactId)) continue;

          await eraseDataSubject({ organizationId, contactId });
          anonymizedInOrganization++;
        }
        return anonymizedInOrganization;
      });
    } catch (err: any) {
      // Falha em uma organização não impede as demais.
      failedOrganizationIds.push(organizationId);
      logger.error(
        { err, organizationId },
        'Falha na anonimização automática de uma organização; seguindo para as demais',
      );
    }
  }

  if (failedOrganizationIds.length > 0) {
    logger.error(
      { anonymizedCount, failedOrganizationIds },
      'Anonimização automática de leads concluída COM FALHAS',
    );
  } else {
    logger.info({ anonymizedCount }, 'Anonimização automática de leads concluída');
  }
  return { anonymizedCount, failedOrganizationIds };
}

export function createAutoAnonymizeWorker() {
  const worker = new Worker(AUTO_ANONYMIZE_QUEUE_NAME, async (_job) => runAutoAnonymizeSweep(), {
    connection: connection as ConnectionOptions,
  });

  worker.on('failed', (job, err) => {
    logger.error({ err, jobId: job?.id }, 'Auto-anonymize worker job falhou');
    if (!job || !isFinalAttempt(job.attemptsMade, job.opts.attempts)) return;
    void recordDeadLetter({
      queue: AUTO_ANONYMIZE_QUEUE_NAME,
      jobId: job.id,
      jobName: job.name,
      attemptsMade: job.attemptsMade,
      error: err,
    });
  });

  worker.on('error', (err) => {
    logger.warn({ message: err.message }, 'AutoAnonymize worker error suppressed (Redis offline)');
  });

  return worker;
}

export async function scheduleAutoAnonymizeJob() {
  if (!connection) return;
  const queue = new Queue(AUTO_ANONYMIZE_QUEUE_NAME, {
    connection: connection as ConnectionOptions,
  });
  registerQueueForMetrics(AUTO_ANONYMIZE_QUEUE_NAME, queue);
  // BullMQ v6 removeu `repeat` de `Queue.add` (viraria um job avulso, nunca mais se repete) —
  // agendamento recorrente agora exige `upsertJobScheduler`, idempotente pelo id abaixo.
  await queue.upsertJobScheduler(
    'auto-anonymize-daily',
    { pattern: '0 3 * * *' }, // Roda todo dia às 3h da manhã
    { name: 'clean-old-disqualified-leads', data: {} },
  );
}
