export interface AsyncLeadScoringJobPayload {
  tenantId: string;
  leadId: string;
  idempotencyKey: string;
  triggeredAt: string;
}

export interface LeadScoringQueueProducerPort {
  enqueue(
    jobName: 'calculate-lead-score',
    payload: AsyncLeadScoringJobPayload,
  ): Promise<{
    jobId: string;
  }>;
}

export async function enqueueAsyncLeadScoringOnCreation(params: {
  tenantId: string;
  leadId: string;
  queue: LeadScoringQueueProducerPort;
  now?: Date;
}): Promise<{ queued: true; jobId: string; idempotencyKey: string }> {
  if (!params.tenantId?.trim() || !params.leadId?.trim()) {
    throw new Error('tenantId e leadId são obrigatórios para enfileirar cálculo de Lead Scoring.');
  }
  const tenantId = params.tenantId.trim();
  const leadId = params.leadId.trim();
  const now = params.now ?? new Date();
  if (Number.isNaN(now.getTime())) {
    throw new Error('now inválido para enfileirar cálculo de Lead Scoring.');
  }
  // encodeURIComponent evita colisão cross-tenant: tenant "a:b"+lead "c" != tenant "a"+lead "b:c".
  const idempotencyKey = `lead-score:${encodeURIComponent(tenantId)}:${encodeURIComponent(leadId)}`;
  const { jobId } = await params.queue.enqueue('calculate-lead-score', {
    tenantId,
    leadId,
    idempotencyKey,
    triggeredAt: now.toISOString(),
  });
  if (!jobId?.trim()) {
    throw new Error('Fila de Lead Scoring não confirmou o job (jobId vazio).');
  }

  return {
    queued: true,
    jobId,
    idempotencyKey,
  };
}
