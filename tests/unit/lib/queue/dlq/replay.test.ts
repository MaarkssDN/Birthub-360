import { describe, expect, it, vi } from 'vitest';
import {
  replayDeadLetter,
  type DeadLetterReplayClient,
} from '../../../../../src/lib/queue/dlq/replay.js';

function setup(row: Record<string, unknown> | null) {
  const findFirst = vi.fn(async () => row);
  const create = vi.fn(async () => ({}));
  const add = vi.fn(async () => ({}));
  const client = { auditLog: { findFirst, create } } as DeadLetterReplayClient;
  return { client, findFirst, create, add, queueFor: () => ({ add }) };
}

const tenantRow = {
  id: 'dlq_abc',
  entityId: 'job-1',
  details: JSON.stringify({
    queue: 'search',
    jobName: 'index',
    scope: 'tenant',
    reprocessKey: 'abc123',
    data: { leadId: 'lead-1' },
  }),
};

describe('replay da DLQ (B2-15)', () => {
  it('replay tenant enfileira com jobId determinístico e audita', async () => {
    const { client, findFirst, create, add, queueFor } = setup(tenantRow);
    const result = await replayDeadLetter(client, queueFor, {
      organizationId: 'org-a',
      deadLetterId: 'dlq_abc',
      actorId: 'user-1',
    });
    expect(result).toEqual({
      replayed: true,
      jobId: 'replay:abc123',
      queue: 'search',
      reprocessKey: 'abc123',
    });
    expect(findFirst.mock.calls[0][0].where).toEqual({
      id: 'dlq_abc',
      action: 'QUEUE_DEAD_LETTER',
      tenantId: 'org-a',
    });
    expect(add).toHaveBeenCalledWith(
      'index',
      { leadId: 'lead-1' },
      { jobId: 'replay:abc123', attempts: 3, backoff: { type: 'exponential', delay: 5000 } },
    );
    expect(create.mock.calls[0][0].data.action).toBe('QUEUE_DEAD_LETTER_REPLAY');
  });

  it('registro de outro tenant = not_found, sem enqueue', async () => {
    const { client, add, queueFor } = setup(null);
    const result = await replayDeadLetter(client, queueFor, {
      organizationId: 'org-b',
      deadLetterId: 'dlq_abc',
      actorId: 'user-1',
    });
    expect(result).toEqual({ replayed: false, reason: 'not_found' });
    expect(add).not.toHaveBeenCalled();
  });

  it('escopo system nunca é replayável', async () => {
    const { client, add, queueFor } = setup({
      ...tenantRow,
      details: JSON.stringify({ queue: 'search', scope: 'system' }),
    });
    const result = await replayDeadLetter(client, queueFor, {
      organizationId: 'org-a',
      deadLetterId: 'dlq_abc',
      actorId: 'user-1',
    });
    expect(result).toEqual({ replayed: false, reason: 'system_scope' });
    expect(add).not.toHaveBeenCalled();
  });

  it('sem organizationId/ator é fail-closed antes de consultar', async () => {
    const { client, findFirst, queueFor } = setup(tenantRow);
    await expect(
      replayDeadLetter(client, queueFor, {
        organizationId: ' ',
        deadLetterId: 'dlq_abc',
        actorId: 'user-1',
      }),
    ).rejects.toThrow('obrigatórios');
    expect(findFirst).not.toHaveBeenCalled();
  });

  it('falha de auditoria não declara replay sucesso', async () => {
    const { client, create, queueFor } = setup(tenantRow);
    create.mockRejectedValue(new Error('db down'));
    const result = await replayDeadLetter(client, queueFor, {
      organizationId: 'org-a',
      deadLetterId: 'dlq_abc',
      actorId: 'user-1',
    });
    expect(result).toEqual({ replayed: false, reason: 'audit_failed' });
  });

  it('details inválido/sem payload/falha de enqueue são fail-closed (COV-RESIL)', async () => {
    const bad = setup({ id: 'dlq_x', entityId: 'j', details: '{invalido' });
    await expect(replayDeadLetter(bad.client, bad.queueFor, { organizationId: 'org-a', deadLetterId: 'dlq_x', actorId: 'u' })).resolves.toEqual({ replayed: false, reason: 'system_scope' });
    const noPayload = setup({ id: 'dlq_y', entityId: 'j', details: JSON.stringify({ scope: 'tenant', queue: 'search' }) });
    await expect(replayDeadLetter(noPayload.client, noPayload.queueFor, { organizationId: 'org-a', deadLetterId: 'dlq_y', actorId: 'u' })).resolves.toEqual({ replayed: false, reason: 'missing_payload' });
    const failing = setup(tenantRow);
    failing.add.mockRejectedValue(new Error('redis down'));
    await expect(replayDeadLetter(failing.client, failing.queueFor, { organizationId: 'org-a', deadLetterId: 'dlq_abc', actorId: 'u' })).resolves.toEqual({ replayed: false, reason: 'enqueue_failed' });
  });
});
