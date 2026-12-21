/**
 * Opt-Out Real: registro + expurgo imediato de mensagens pendentes (Agente 69 Eli).
 *
 * A lógica de purga mora em `src/lib/queue/optOutPurge.ts` (sem ciclo de imports e
 * reutilizável por todas as entradas de opt-out); este módulo mantém a API histórica
 * (`cancelPendingJobsForOptOut`, `recordOptOutAndPurgePendingJobs`) e o ponto de
 * entrada unificado registro+purga.
 */

import type { Queue } from 'bullmq';
import {
  type CancelJobsResult,
  purgePendingJobsForOptOutScope,
} from '../../../lib/queue/optOutPurge.js';
import { hasAnyIdentifier, normalizeOptOutSubject } from '../../../shared/domain/optOut.js';
import {
  type OptOutRecord,
  type OptOutRepository,
  type RecordOptOutInput,
  recordOptOut,
} from '../../../shared/services/optOutService.js';

export {
  type CancelJobsResult,
  type CancelPendingJobsParams,
  cancelPendingJobsForOptOut,
  purgePendingJobsForOptOutScope,
} from '../../../lib/queue/optOutPurge.js';

/**
 * Ponto de entrada unificado: registra o opt-out e purga mensagens agendadas simultaneamente,
 * respeitando o escopo (só `global`/`whatsapp` purgam a fila `whatsapp-command` — ver
 * `optOutPurge.ts` para o porquê de as filas scanner e `critical-mail` ficarem fora).
 *
 * Sujeito identificável SEM lead: `input.subject` aceita `phoneE164`/`email` sem `leadId`
 * (ex.: STOP inbound de um número que só existe como Contact, ou ainda não sincronizado).
 * `queueInstance` omitido usa a fila real; `null` explícito = "não purgar fila".
 */
export async function recordOptOutAndPurgePendingJobs(
  repo: OptOutRepository,
  input: RecordOptOutInput,
  queueInstance?: Queue<any> | Queue<any>[] | null,
): Promise<{ record: OptOutRecord | null; purgeResult: CancelJobsResult }> {
  const record = await recordOptOut(repo, input);

  const normalized = normalizeOptOutSubject(input.subject);

  // Sem identificador aproveitável não há registro nem o que purgar — `recordOptOut` já
  // devolveu `null` com WARN; pular a varredura da fila é só higiene (mesmo resultado).
  if (!hasAnyIdentifier(normalized)) {
    return {
      record,
      purgeResult: { cancelledJobsCount: 0, jobIds: [] },
    };
  }

  const purgeResult = await purgePendingJobsForOptOutScope(
    { organizationId: input.organizationId, scope: input.scope, subject: input.subject },
    queueInstance,
  );

  return { record, purgeResult };
}
