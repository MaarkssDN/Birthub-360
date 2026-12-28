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

function cleanCopyId(value: unknown): string {
  return typeof value === 'string'
    ? value
        .normalize('NFKC')
        .replace(/[\u200b-\u200d\ufeff\u00ad]/g, '')
        .trim()
    : '';
}

export async function enqueueAsyncLeadScoringOnCreation(params: {
  tenantId: string;
  leadId: string;
  queue: LeadScoringQueueProducerPort;
  now?: Date;
}): Promise<{ queued: true; jobId: string; idempotencyKey: string }> {
  // Cópia de PDF/planilha/página traz id fullwidth ou com zero-width: sem
  // limpar, o job nasce para tenant/lead fantasma e a chave de idempotência
  // não deduplica o retry com a forma limpa. Só-invisível vale como vazio.
  const tenantId = cleanCopyId(params.tenantId);
  const leadId = cleanCopyId(params.leadId);
  if (!tenantId || !leadId) {
    throw new Error('tenantId e leadId são obrigatórios para enfileirar cálculo de Lead Scoring.');
  }
  const idempotencyKey = `lead-score:${tenantId}:${leadId}`;
  const { jobId } = await params.queue.enqueue('calculate-lead-score', {
    tenantId,
    leadId,
    idempotencyKey,
    triggeredAt: (params.now ?? new Date()).toISOString(),
  });

  return {
    queued: true,
    jobId,
    idempotencyKey,
  };
}
