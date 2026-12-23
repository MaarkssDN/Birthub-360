import { describe, expect, it, vi } from 'vitest';
import { enqueueAsyncLeadScoringOnCreation } from '../scoring.engine.js';

describe('enqueueAsyncLeadScoringOnCreation — tenant e falso sucesso', () => {
import {
  type AsyncLeadScoringJobPayload,
  enqueueAsyncLeadScoringOnCreation,
} from '../scoring.engine.js';
function fakeQueue() {
  const payloads: AsyncLeadScoringJobPayload[] = [];
  return {
    payloads,
    queue: {
      enqueue: vi.fn(
        async (_jobName: 'calculate-lead-score', payload: AsyncLeadScoringJobPayload) => {
          payloads.push(payload);
          return { jobId: `job-${payloads.length}` };
        },
      ),
    },
  };
}
describe('enqueueAsyncLeadScoringOnCreation', () => {
  it('enfileira com tenant/lead limpos e chave de idempotência estável', async () => {
    const { queue, payloads } = fakeQueue();
    const result = await enqueueAsyncLeadScoringOnCreation({
      tenantId: ' tenant-1 ',
      leadId: 'lead-1',
      queue,
      now: new Date('2026-12-19T16:00:00.000Z'),
    });
    expect(result).toEqual({
      queued: true,
      jobId: 'job-1',
      idempotencyKey: 'lead-score:tenant-1:lead-1',
    });
    expect(payloads).toEqual([
      {
        tenantId: 'tenant-1',
        leadId: 'lead-1',
        idempotencyKey: 'lead-score:tenant-1:lead-1',
        triggeredAt: '2026-12-19T16:00:00.000Z',
      },
    ]);
  });
  it('FIX-CRM-RECEITA-16: id fullwidth/invisível casa a forma limpa e deduplica a chave', async () => {
    const { queue, payloads } = fakeQueue();
    const result = await enqueueAsyncLeadScoringOnCreation({
      tenantId: 'ｔｅｎａｎｔ-１',
      leadId: 'lead​-1',
      queue,
      now: new Date('2026-12-19T16:00:00.000Z'),
    });
    expect(result.idempotencyKey).toBe('lead-score:tenant-1:lead-1');
    expect(payloads[0]?.tenantId).toBe('tenant-1');
    expect(payloads[0]?.leadId).toBe('lead-1');
  });
  it('FIX-CRM-RECEITA-16: tenant/lead só-invisível rejeita sem enfileirar', async () => {
    const { queue } = fakeQueue();
    await expect(
      enqueueAsyncLeadScoringOnCreation({ tenantId: '​﻿', leadId: 'lead-1', queue }),
    ).rejects.toThrow('tenantId e leadId são obrigatórios');
    await expect(
      enqueueAsyncLeadScoringOnCreation({ tenantId: 'tenant-1', leadId: '​', queue }),
    ).rejects.toThrow('tenantId e leadId são obrigatórios');
    expect(queue.enqueue).not.toHaveBeenCalled();
  });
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
import {
  type AsyncLeadScoringJobPayload,
  enqueueAsyncLeadScoringOnCreation,
} from '../scoring.engine.js';
function fakeQueue() {
  const payloads: AsyncLeadScoringJobPayload[] = [];
  return {
    payloads,
    queue: {
      enqueue: vi.fn(
        async (_jobName: 'calculate-lead-score', payload: AsyncLeadScoringJobPayload) => {
          payloads.push(payload);
          return { jobId: `job-${payloads.length}` };
        },
      ),
    },
  };
}
describe('enqueueAsyncLeadScoringOnCreation', () => {
  it('enfileira com tenant/lead limpos e chave de idempotência estável', async () => {
    const { queue, payloads } = fakeQueue();
    const result = await enqueueAsyncLeadScoringOnCreation({
      tenantId: ' tenant-1 ',
      leadId: 'lead-1',
      queue,
      now: new Date('2026-12-19T16:00:00.000Z'),
    expect(result).toEqual({
      queued: true,
      jobId: 'job-1',
      idempotencyKey: 'lead-score:tenant-1:lead-1',
    expect(payloads).toEqual([
      {
        tenantId: 'tenant-1',
        idempotencyKey: 'lead-score:tenant-1:lead-1',
        triggeredAt: '2026-12-19T16:00:00.000Z',
      },
    ]);
  it('FIX-CRM-RECEITA-16: id fullwidth/invisível casa a forma limpa e deduplica a chave', async () => {
    const { queue, payloads } = fakeQueue();
    const result = await enqueueAsyncLeadScoringOnCreation({
      tenantId: 'ｔｅｎａｎｔ-１',
      leadId: 'lead​-1',
      queue,
      now: new Date('2026-12-19T16:00:00.000Z'),
    expect(result.idempotencyKey).toBe('lead-score:tenant-1:lead-1');
    expect(payloads[0]?.tenantId).toBe('tenant-1');
    expect(payloads[0]?.leadId).toBe('lead-1');
  it('FIX-CRM-RECEITA-16: tenant/lead só-invisível rejeita sem enfileirar', async () => {
    const { queue } = fakeQueue();
      enqueueAsyncLeadScoringOnCreation({ tenantId: '​﻿', leadId: 'lead-1', queue }),
    ).rejects.toThrow('tenantId e leadId são obrigatórios');
      enqueueAsyncLeadScoringOnCreation({ tenantId: 'tenant-1', leadId: '​', queue }),
    ).rejects.toThrow('tenantId e leadId são obrigatórios');
    expect(queue.enqueue).not.toHaveBeenCalled();
        now: new Date('invalid'),
    ).rejects.toThrow(/now inválido/);
  });
});
