/**
 * Replay da DLQ (B2-15) — reprocessamento tenant-scoped, idempotente e auditado.
 *
 * Regras fail-closed:
 * - Só replay com organizationId explícito e registro pertencente a esse tenant
 *   (a busca já filtra por tenantId; registro de outro tenant = não encontrado,
 *   sem vazar existência).
 * - Escopo system não tem payload e nunca é replayável por esta via.
 * - O job reenfileirado usa jobId determinístico derivado da reprocessKey:
 *   replay repetido do mesmo registro não duplica o efeito na fila.
 * - Auditoria do replay é gravada com id determinístico por reprocessKey+ator;
 *   se a auditoria falhar, o replay NÃO é declarado sucesso.
 *
 * Cliente e fila são injetados: o chamador controla transação/RLS e a fila de
 * destino (que precisa ser a fila original do job).
 */

export interface DeadLetterReplayClient {
  auditLog: {
    findFirst(args: {
      where: Record<string, unknown>;
      select: Record<string, boolean>;
    }): Promise<Record<string, unknown> | null>;
    create(args: { data: Record<string, unknown> }): Promise<unknown>;
  };
}

export interface DeadLetterReplayQueue {
  add(
    name: string,
    data: unknown,
    opts: { jobId: string; attempts: number; backoff: { type: 'exponential'; delay: number } },
  ): Promise<unknown>;
}

export type DeadLetterReplayResult =
  | { replayed: true; jobId: string; queue: string; reprocessKey: string }
  | {
      replayed: false;
      reason: 'not_found' | 'system_scope' | 'missing_payload' | 'enqueue_failed' | 'audit_failed';
    };

function parseDetails(details: unknown): Record<string, unknown> {
  if (typeof details !== 'string') return {};
  try {
    const parsed = JSON.parse(details);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export async function replayDeadLetter(
  client: DeadLetterReplayClient,
  queueFor: (queueName: string) => DeadLetterReplayQueue | null,
  input: { organizationId: string; deadLetterId: string; actorId: string },
): Promise<DeadLetterReplayResult> {
  const organizationId = input.organizationId?.trim();
  const deadLetterId = input.deadLetterId?.trim();
  const actorId = input.actorId?.trim();
  if (!organizationId || !deadLetterId || !actorId) {
    throw new Error('replayDeadLetter: organizationId, deadLetterId e actorId são obrigatórios');
  }

  const row = await client.auditLog.findFirst({
    where: { id: deadLetterId, action: 'QUEUE_DEAD_LETTER', tenantId: organizationId },
    select: { id: true, entityId: true, details: true },
  });
  if (!row) return { replayed: false, reason: 'not_found' };

  const details = parseDetails(row.details);
  if (details.scope !== 'tenant') return { replayed: false, reason: 'system_scope' };
  if (details.data === undefined || typeof details.queue !== 'string') {
    return { replayed: false, reason: 'missing_payload' };
  }

  const reprocessKey =
    typeof details.reprocessKey === 'string' ? details.reprocessKey : deadLetterId;
  const jobId = `replay:${reprocessKey}`;
  const queue = queueFor(details.queue);
  if (!queue) return { replayed: false, reason: 'enqueue_failed' };

  try {
    await queue.add(
      typeof details.jobName === 'string' ? details.jobName : 'replay',
      details.data,
      { jobId, attempts: 3, backoff: { type: 'exponential', delay: 5_000 } },
    );
  } catch {
    return { replayed: false, reason: 'enqueue_failed' };
  }

  try {
    await client.auditLog.create({
      data: {
        id: `dlq_replay_${reprocessKey}_${actorId}`,
        action: 'QUEUE_DEAD_LETTER_REPLAY',
        entity: 'Queue',
        entityId: typeof row.entityId === 'string' ? row.entityId : null,
        actorId,
        tenantId: organizationId,
        details: JSON.stringify({ queue: details.queue, reprocessKey, jobId }),
      },
    });
  } catch (err: any) {
    // P2002 = replay já auditado por este ator: idempotente, não é falha nova.
    if (err?.code !== 'P2002') return { replayed: false, reason: 'audit_failed' };
  }

  return { replayed: true, jobId, queue: details.queue, reprocessKey };
}
