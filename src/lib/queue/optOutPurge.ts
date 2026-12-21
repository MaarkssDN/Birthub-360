/**
 * Purga de jobs pendentes por opt-out (Agente 69 Eli — R2/purga por canal).
 *
 * A ÚNICA fila de envio por destinatário é `whatsapp-command` (payload com
 * organizationId/number/context.leadId). As demais filas de contato são scanners por
 * organização (cadence-run, whatsapp-followup, sdr-cold-call: payload sem destinatário) —
 * purgar por sujeito nelas removeria o scan do tenant inteiro, então o mecanismo correto
 * ali é o gate de opt-out na execução, não a purga. `critical-mail` é transacional
 * (recuperação de senha/2FA) e NUNCA é purgada por opt-out comercial.
 *
 * Escopo: só `global`/`whatsapp` purgam a fila do WhatsApp; opt-out restrito a
 * `email`/`voice` não cancela envios de WhatsApp (o titular pediu para parar um canal,
 * não os demais). Voz (callSuppression, escopo voice) portanto não purga WhatsApp.
 *
 * Mora em lib/queue (não em features/notifications) para poder ser importado por
 * shared/services/optOutCheck sem ciclo (optOutService reexporta optOutCheck) e sem
 * arrastar BullMQ/Redis no load: a fila real só é importada dinamicamente quando a
 * purga de fato roda e nenhuma fila foi injetada.
 */

import type { JobType, Queue } from 'bullmq';
import { logger } from '../logger.js';
import type { OptOutScope, OptOutSubject } from '../../shared/domain/optOut.js';
import { normalizeOptOutSubject } from '../../shared/domain/optOut.js';
import type { WhatsAppCommand } from './whatsappCommand.queue.js';

export interface CancelPendingJobsParams {
  organizationId: string;
  /**
   * Sujeito identificável — NENHUM campo é obrigatório isoladamente, mas pelo menos um
   * identificador aproveitável (leadId, telefone ou e-mail) precisa existir para a purga
   * ter o que casar. Um opt-out por contato SEM lead aberto (ex.: STOP de número que só
   * existe como Contact, ou telefone ainda não sincronizado) é válido: `leadId` fica
   * `null` e o casamento acontece por `phoneE164`/`email` — mesma regra de
   * `normalizeOptOutSubject`/`hasAnyIdentifier` usada na persistência do `OptOutRecord`.
   */
  leadId?: string | null;
  phoneE164?: string | null;
  email?: string | null;
}

export interface CancelJobsResult {
  cancelledJobsCount: number;
  jobIds: string[];
}

/**
 * Normaliza número para dígitos significativos (últimos 8 ou 9 dígitos) para correspondência flexível.
 */
function extractSignificantDigits(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, '');
  return digits.length >= 8 ? digits.slice(-8) : null;
}

/**
 * Estados BullMQ em que um job ainda NÃO foi executado e pode ser suprimido. Cobre todos os
 * estados pendentes do BullMQ v6: 'waiting', 'delayed' (backoff/retry agendado), 'prioritized'
 * (jobs com priority) e 'waiting-children' (jobs bloqueados por filho). Omitir 'prioritized' ou
 * 'waiting-children' deixaria escapar exatamente os envios comerciais mais "quentes" do opt-out —
 * a revogação precisa ser a trava mais forte (LGPD).
 */
const PENDING_JOB_STATES: JobType[] = ['waiting', 'delayed', 'prioritized', 'waiting-children'];

/** Extrai string de forma defensiva — payloads de fila não são contratualmente confiáveis. */
function asNonEmptyString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Cancela jobs pendentes/agendados em uma ou mais filas BullMQ que casem com o sujeito que
 * solicitou opt-out. `queueInstance` aceita uma fila, um array de filas (purga agregada —
 * ONDA-022/P1-01b, PEND-116) ou `null`/`undefined` (filas desabilitadas — WARN + vazio).
 */
export async function cancelPendingJobsForOptOut(
  params: CancelPendingJobsParams,
  // `null` explícito é aceito (e tratado com WARN + purga vazia abaixo): callers como
  // `recordOptOutAndPurgePendingJobs` repassam filas que podem estar desabilitadas
  // (`whatsappCommandQueue` é `null` quando ENABLE_QUEUES=false).
  queueInstance?: Queue<any> | Queue<any>[] | null,
): Promise<CancelJobsResult> {
  const { organizationId, leadId, phoneE164, email } = params;
  // Default histórico: fila whatsapp-command (import dinâmico — ver cabeçalho).
  // `null` explícito = "não purgar fila".
  const resolvedQueueInstance =
    queueInstance === undefined
      ? ((await import('./whatsappCommand.queue.js')).whatsappCommandQueue as Queue<any> | null)
      : queueInstance;
  const targetPhoneSuffix = extractSignificantDigits(phoneE164);
  const targetEmail = email ? email.trim().toLowerCase() : null;

  // Sem NENHUM identificador aproveitável não há o que casar — evita varrer a fila inteira
  // à toa (e mantém simetria com `recordOptOut`, que também não grava registro inerte).
  // `hasAnyIdentifier` espera a forma normalizada; aqui os alvos já são derivadas
  // (sufixo de telefone/e-mail normalizado), então a checagem equivalente é direta.
  const hasMatchableIdentifier =
    (leadId?.trim().length ?? 0) > 0 || targetPhoneSuffix !== null || targetEmail !== null;
  if (!hasMatchableIdentifier) {
    logger.warn(
      { organizationId },
      'Opt-Out Real: purga de jobs ignorada — sujeito sem identificador aproveitável (leadId, telefone ou e-mail).',
    );
    return { cancelledJobsCount: 0, jobIds: [] };
  }

  const cancelledJobIds: string[] = [];
  const queues = Array.isArray(resolvedQueueInstance)
    ? resolvedQueueInstance
    : [resolvedQueueInstance];

  for (const queue of queues) {
    // A fila pode estar nula quando queues estão desabilitadas (ENABLE_QUEUES=false) ou em
    // contextos de teste — nesse caso não há nada a purgar, mas o registro do opt-out (feito por
    // recordOptOutAndPurgePendingJobs) continua válido e os gates de envio por canal seguem
    // bloqueando. Retornar vazio aqui é correto; logar como erro seria falso alarme.
    if (!queue || typeof queue.getJobs !== 'function') {
      logger.warn(
        { organizationId, queueName: queue?.name ?? null },
        'Opt-Out Real: fila BullMQ indisponível/nula — purga de jobs pendentes ignorada (opt-out permanece registrado).',
      );
      continue;
    }

    try {
      // Buscar jobs em TODOS os estados ainda não executados (ver PENDING_JOB_STATES).
      const pendingJobs = await queue.getJobs(PENDING_JOB_STATES);

      for (const job of pendingJobs) {
        // Isolamento por job: um remove() que falha (ex.: job transitou para 'active' entre o
        // getJobs e o remove — race real de revogação) ou um payload malformado NÃO pode abortar
        // a purga dos jobs restantes que também casam com o opt-out.
        try {
          const data = job.data as Partial<WhatsAppCommand> & {
            organizationId?: string;
            leadId?: string;
            email?: string;
            number?: string;
            context?: { leadId?: string | null; email?: string | null };
          };

          if (data.organizationId !== organizationId) {
            continue;
          }

          let matches = false;

          // 1. Casamento por Lead ID
          const jobLeadId = asNonEmptyString(data.leadId) ?? asNonEmptyString(data.context?.leadId);
          if (leadId && jobLeadId && jobLeadId === leadId) {
            matches = true;
          }

          // 2. Casamento por Telefone
          if (!matches) {
            const jobNumber = asNonEmptyString(data.number);
            if (targetPhoneSuffix && jobNumber) {
              const jobPhoneSuffix = extractSignificantDigits(jobNumber);
              if (jobPhoneSuffix && jobPhoneSuffix === targetPhoneSuffix) {
                matches = true;
              }
            }
          }

          // 3. Casamento por E-mail
          if (!matches && targetEmail) {
            const rawJobEmail =
              asNonEmptyString(data.email) ?? asNonEmptyString(data.context?.email);
            const jobEmail = rawJobEmail ? rawJobEmail.toLowerCase() : null;
            if (jobEmail && jobEmail === targetEmail) {
              matches = true;
            }
          }

          if (matches) {
            await job.remove();
            cancelledJobIds.push(job.id ?? 'unknown');
            logger.info(
              {
                organizationId,
                jobId: job.id,
                queueName: queue.name,
                matchedBy: leadId ? 'leadId' : targetPhoneSuffix ? 'phone' : 'email',
              },
              'Opt-Out Real: job agendado/pendente cancelado e removido imediatamente da fila BullMQ.',
            );
          }
        } catch (jobErr) {
          // Job que falhou no remove (provavelmente já ativo) ou payload ilegível: registra e
          // segue para o próximo — a supressão residual fica a cargo do gate de envio por canal
          // (isOptedOut/checkOptOutStatus), que consulta o registro de opt-out no momento do envio.
          logger.error(
            { err: jobErr, organizationId, jobId: job.id, queueName: queue.name },
            'Opt-Out Real: falha ao remover um job pendente — continuando varredura dos demais.',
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

export interface PurgePendingJobsForOptOutInput {
  organizationId: string;
  scope: OptOutScope;
  subject: OptOutSubject;
}

/**
 * Purga respeitando o escopo do opt-out, para TODAS as entradas que registram opt-out
 * (STOP WhatsApp, réplica de e-mail, manual/LGPD, cadência adaptativa) — antes só o STOP
 * do WhatsApp purgava, e jobs já enfileirados sobreviviam a opt-outs de outros canais
 * até o gate de envio. Falha de purga NÃO desfaz o registro (quem chama já gravou o
 * opt-out; o gate de envio é a trava residual), mas nunca é silenciosa: log de erro.
 */
export async function purgePendingJobsForOptOutScope(
  input: PurgePendingJobsForOptOutInput,
  queueInstance?: Queue<any> | Queue<any>[] | null,
): Promise<CancelJobsResult> {
  if (input.scope !== 'global' && input.scope !== 'whatsapp') {
    return { cancelledJobsCount: 0, jobIds: [] };
  }
  const normalized = normalizeOptOutSubject(input.subject);
  try {
    return await cancelPendingJobsForOptOut(
      {
        organizationId: input.organizationId,
        leadId: normalized.leadId,
        phoneE164: normalized.phoneE164,
        email: normalized.email,
      },
      queueInstance,
    );
  } catch (err) {
    logger.error(
      { err, organizationId: input.organizationId, scope: input.scope },
      'Opt-Out: falha ao purgar jobs pendentes — opt-out permanece registrado e o gate de envio bloqueia.',
    );
    return { cancelledJobsCount: 0, jobIds: [] };
  }
}
