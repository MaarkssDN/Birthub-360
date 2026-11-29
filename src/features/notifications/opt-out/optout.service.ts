/**
 * Opt-Out Real: Cancelamento e expurgo imediato de mensagens pendentes em filas BullMQ
 * Requisito Eli (Squad 60 - Agente 69)
 *
 * Ao receber um pedido de opt-out (STOP/SAIR), remove imediatamente jobs agendados/em espera
 * para o titular nas filas de mensageria (WhatsApp, Cadência, Notificações), prevenindo disparos indevidos.
 *
 * ONDA-022/P1-01b (PEND-116): a purga cobre TODOS os estados BullMQ v6 em que um job ainda não
 * executou ('waiting', 'delayed', 'prioritized', 'waiting-children'), tolera payload malformado
 * e falha de `remove()` em job individual (race com transição para 'active') sem abortar a
 * varredura, e aceita múltiplas filas para agregar a purga (ex.: whatsapp + cadência).
 */

import type { Queue, Job } from 'bullmq';
import { logger } from '../../../lib/logger.js';
import {
  whatsappCommandQueue,
  type WhatsAppCommand,
} from '../../../lib/queue/whatsappCommand.queue.js';
import {
  recordOptOut,
  type RecordOptOutInput,
  type OptOutRecord,
  type OptOutRepository,
} from '../../../shared/services/optOutService.js';

export interface CancelPendingJobsParams {
  organizationId: string;
  leadId?: string | null;
  phoneE164?: string | null;
  email?: string | null;
}

export interface CancelJobsResult {
  cancelledJobsCount: number;
  jobIds: string[];
}

/** Estados BullMQ v6 em que o job ainda NÃO executou — os únicos canceláveis por opt-out. */
const PENDING_JOB_STATES = ['waiting', 'delayed', 'prioritized', 'waiting-children'] as const;

/**
 * Normaliza número para dígitos significativos (últimos 8 dígitos) para correspondência flexível.
 * Só aceita string — payload malformado (número/objeto) devolve null em vez de derrubar a varredura.
 */
function extractSignificantDigits(phone: string | null | undefined): string | null {
  if (typeof phone !== 'string' || !phone) return null;
  const digits = phone.replace(/\D/g, '');
  return digits.length >= 8 ? digits.slice(-8) : null;
}

function asNonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

/**
 * Um job "casa" com o opt-out quando o tenant bate E qualquer identificador disponível
 * (leadId > telefone > e-mail) corresponde. Identificadores ausentes no payload simplesmente
 * não casam por aquele critério — nunca derrubam o loop.
 */
function jobMatchesOptOut(
  data: Record<string, unknown>,
  params: {
    organizationId: string;
    leadId: string | null;
    phoneSuffix: string | null;
    email: string | null;
  },
): boolean {
  if (data.organizationId !== params.organizationId) return false;

  const context =
    data.context && typeof data.context === 'object'
      ? (data.context as Record<string, unknown>)
      : null;

  // 1. Casamento por Lead ID
  const jobLeadId = asNonEmptyString(data.leadId) ?? asNonEmptyString(context?.leadId);
  if (params.leadId && jobLeadId && jobLeadId === params.leadId) return true;

  // 2. Casamento por Telefone
  const jobNumber = asNonEmptyString(data.number);
  if (params.phoneSuffix && jobNumber) {
    const jobPhoneSuffix = extractSignificantDigits(jobNumber);
    if (jobPhoneSuffix && jobPhoneSuffix === params.phoneSuffix) return true;
  }

  // 3. Casamento por E-mail
  const jobEmail = (
    asNonEmptyString(data.email) ??
    asNonEmptyString(context?.email) ??
    ''
  ).toLowerCase();
  if (params.email && jobEmail && jobEmail === params.email) return true;

  return false;
}

/**
 * Cancela jobs pendentes/agendados em uma ou mais filas BullMQ que casem com o sujeito que
 * solicitou opt-out. `queueInstance` aceita uma fila, um array de filas (purga agregada) ou
 * `null`/`undefined` (filas desabilitadas — retorna vazio sem lançar).
 *
 * Resiliência (regressão Onda4-69): a falha de `remove()` em UM job — ex.: ele transitou para
 * 'active' entre o `getJobs` e o `remove` — é logada e o loop continua; o job falho não entra
 * em `jobIds` (não foi de fato cancelado).
 */
export async function cancelPendingJobsForOptOut(
  params: CancelPendingJobsParams,
  queueInstance: Queue<any> | Queue<any>[] | null | undefined = whatsappCommandQueue as Queue<any>,
): Promise<CancelJobsResult> {
  const { organizationId } = params;
  const leadId = asNonEmptyString(params.leadId);
  const phoneSuffix = extractSignificantDigits(params.phoneE164);
  const email = asNonEmptyString(params.email)?.toLowerCase() ?? null;

  // Sem nenhum identificador aproveitável não há o que casar — evita varrer a fila inteira
  // à toa (e um opt-out "no escuro" jamais deveria existir: recordOptOut já barra isso antes).
  if (!leadId && !phoneSuffix && !email) {
    return { cancelledJobsCount: 0, jobIds: [] };
  }

  const queues = Array.isArray(queueInstance)
    ? queueInstance
    : queueInstance
      ? [queueInstance]
      : [];

  const cancelledJobIds: string[] = [];

  for (const queue of queues) {
    if (!queue) continue;
    try {
      // Buscar jobs nos estados que ainda não foram executados (BullMQ v6).
      const pendingJobs = await queue.getJobs([...PENDING_JOB_STATES]);

      for (const job of pendingJobs) {
        const data = job.data as Partial<WhatsAppCommand> & Record<string, unknown>;
        if (!data || typeof data !== 'object') continue;

        if (
          !jobMatchesOptOut(data as Record<string, unknown>, {
            organizationId,
            leadId,
            phoneSuffix,
            email,
          })
        ) {
          continue;
        }

        try {
          await job.remove();
          cancelledJobIds.push(job.id ?? 'unknown');
          logger.info(
            {
              organizationId,
              jobId: job.id,
              queueName: queue.name,
              matchedBy: leadId ? 'leadId' : phoneSuffix ? 'phone' : 'email',
            },
            'Opt-Out Real: job agendado/pendente cancelado e removido imediatamente da fila BullMQ.',
          );
        } catch (removeErr) {
          // Race real: o job pode ter transitado para 'active' entre getJobs() e remove() —
          // BullMQ rejeita. Não conta como cancelado e NÃO aborta os demais jobs da varredura.
          logger.warn(
            { err: removeErr, organizationId, jobId: job.id, queueName: queue.name },
            'Opt-Out Real: remove() de job falhou (provável corrida com execução) — seguindo a varredura.',
          );
        }
      }
    } catch (err) {
      logger.error(
        { err, organizationId, queueName: queue?.name },
        'Opt-Out Real: erro ao cancelar jobs pendentes na fila BullMQ.',
      );
    }
  }

  return {
    cancelledJobsCount: cancelledJobIds.length,
    jobIds: cancelledJobIds,
  };
}

/**
 * Ponto de entrada unificado: registra o opt-out e purga mensagens agendadas simultaneamente.
 * `queueInstance` aceita uma fila, array de filas ou null (ver `cancelPendingJobsForOptOut`).
 */
export async function recordOptOutAndPurgePendingJobs(
  repo: OptOutRepository,
  input: RecordOptOutInput,
  queueInstance?: Queue<any> | Queue<any>[] | null,
): Promise<{ record: OptOutRecord | null; purgeResult: CancelJobsResult }> {
  const record = await recordOptOut(repo, input);

  const purgeResult = await cancelPendingJobsForOptOut(
    {
      organizationId: input.organizationId,
      leadId: input.subject.leadId,
      phoneE164: input.subject.phoneE164,
      email: input.subject.email,
    },
    queueInstance,
  );

  return {
    record,
    purgeResult,
  };
}
