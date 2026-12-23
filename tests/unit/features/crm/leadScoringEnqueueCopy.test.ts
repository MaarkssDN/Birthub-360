import { describe, expect, it, vi } from 'vitest';
import { enqueueAsyncLeadScoringOnCreation } from '../../../../src/features/crm/scoring/scoring.engine.js';

describe('lead scoring enqueue copy artifacts', () => {
  it('normalizes fullwidth tenant/lead ids into one idempotency key', async () => {
    const enqueue = vi.fn(async () => ({ jobId: 'job-1' }));
    const result = await enqueueAsyncLeadScoringOnCreation({
      tenantId: 'ｔｅｎａｎｔ－１',
      leadId: 'ｌｅａｄ－７７',
      queue: { enqueue },
      now: new Date('2026-12-22T03:15:00.000Z'),
    });
    expect(result.idempotencyKey).toBe('lead-score:tenant-1:lead-77');
    expect(enqueue).toHaveBeenCalledWith('calculate-lead-score', {
      tenantId: 'tenant-1',
      leadId: 'lead-77',
      idempotencyKey: 'lead-score:tenant-1:lead-77',
      triggeredAt: '2026-12-22T03:15:00.000Z',
    });
  });

  it('strips zero-width/BOM/soft hyphen inside ids', async () => {
    const enqueue = vi.fn(async () => ({ jobId: 'job-2' }));
    const result = await enqueueAsyncLeadScoringOnCreation({
      tenantId: 'ten\u200bant\ufeff-1',
      leadId: 'lead\u00ad-77',
      queue: { enqueue },
    });
    expect(result.idempotencyKey).toBe('lead-score:tenant-1:lead-77');
  });

  it('rejects only-invisible ids instead of enqueueing a phantom lead', async () => {
    const enqueue = vi.fn(async () => ({ jobId: 'job-3' }));
    await expect(
      enqueueAsyncLeadScoringOnCreation({
        tenantId: 'tenant-1',
        leadId: '\u200b\ufeff',
        queue: { enqueue },
      }),
    ).rejects.toThrow('tenantId e leadId são obrigatórios');
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('preserves case of real ids', async () => {
    const enqueue = vi.fn(async () => ({ jobId: 'job-4' }));
    const result = await enqueueAsyncLeadScoringOnCreation({
      tenantId: 'Tenant-AbC',
      leadId: 'Lead-XyZ',
      queue: { enqueue },
    });
    expect(result.idempotencyKey).toBe('lead-score:Tenant-AbC:Lead-XyZ');
  });
});
