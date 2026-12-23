import { describe, expect, it, vi } from 'vitest';
import { enqueueAsyncLeadScoringOnCreation } from '../scoring.engine.js';

describe('enqueueAsyncLeadScoringOnCreation — tenant e falso sucesso', () => {
  it('chave de idempotência não colide entre tenants com separador no id', async () => {
    const enqueue = vi.fn(async () => ({ jobId: 'job-1' }));
    const a = await enqueueAsyncLeadScoringOnCreation({
      tenantId: 'a:b',
      leadId: 'c',
      queue: { enqueue },
    });
    const b = await enqueueAsyncLeadScoringOnCreation({
      tenantId: 'a',
      leadId: 'b:c',
      queue: { enqueue },
    });
    expect(a.idempotencyKey).not.toBe(b.idempotencyKey);
  });

  it('jobId vazio da fila é falha, não sucesso', async () => {
    await expect(
      enqueueAsyncLeadScoringOnCreation({
        tenantId: 'org-1',
        leadId: 'lead-1',
        queue: { enqueue: async () => ({ jobId: '  ' }) },
      }),
    ).rejects.toThrow('jobId vazio');
  });

  it('now inválido é rejeitado antes de enfileirar', async () => {
    const enqueue = vi.fn(async () => ({ jobId: 'job-1' }));
    await expect(
      enqueueAsyncLeadScoringOnCreation({
        tenantId: 'org-1',
        leadId: 'lead-1',
        queue: { enqueue },
        now: new Date('inválida'),
      }),
    ).rejects.toThrow('now inválido');
    expect(enqueue).not.toHaveBeenCalled();
  });
});
