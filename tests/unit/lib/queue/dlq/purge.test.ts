import { describe, expect, it, vi } from 'vitest';
import {
  purgeExpiredDeadLetters,
  type DeadLetterPurgeClient,
} from '../../../../../src/lib/queue/dlq/purge.js';

function setup(ids: string[]) {
  const findMany = vi.fn(async () => ids.map((id) => ({ id })));
  const deleteMany = vi.fn(async () => ({ count: ids.length }));
  return { client: { auditLog: { findMany, deleteMany } } as DeadLetterPurgeClient, findMany, deleteMany };
}

describe('expurgo de retenção da DLQ (B2-15)', () => {
  it('dry-run por padrão: conta candidatos e não apaga', async () => {
    const { client, deleteMany } = setup(['dlq_1', 'dlq_2']);
    const result = await purgeExpiredDeadLetters(client, { now: new Date('2026-12-16T00:00:00Z') });
    expect(result).toMatchObject({ dryRun: true, candidates: 2, deleted: 0, hasMore: false });
    expect(deleteMany).not.toHaveBeenCalled();
  });

  it('execute apaga só QUEUE_DEAD_LETTER expirado, nunca auditoria de replay', async () => {
    const { client, findMany, deleteMany } = setup(['dlq_1']);
    const result = await purgeExpiredDeadLetters(client, {
      execute: true,
      retentionDays: 30,
      now: new Date('2026-12-16T00:00:00Z'),
    });
    expect(result.deleted).toBe(1);
    expect(findMany.mock.calls[0][0].where.action).toBe('QUEUE_DEAD_LETTER');
    expect(deleteMany.mock.calls[0][0].where.action).toBe('QUEUE_DEAD_LETTER');
    expect(result.cutoff.toISOString()).toBe('2026-11-16T00:00:00.000Z');
  });

  it('retenção abaixo do mínimo é elevada a 7 dias (nunca apagar tudo)', async () => {
    const { client } = setup([]);
    const result = await purgeExpiredDeadLetters(client, {
      retentionDays: 0,
      now: new Date('2026-12-16T00:00:00Z'),
    });
    expect(result.cutoff.toISOString()).toBe('2026-12-09T00:00:00.000Z');
  });

  it('lote tem teto e sinaliza hasMore', async () => {
    const { client, findMany } = setup(['a', 'b', 'c']);
    const result = await purgeExpiredDeadLetters(client, { batchSize: 2 });
    expect(result).toMatchObject({ candidates: 2, hasMore: true });
    expect(findMany.mock.calls[0][0].take).toBe(3);
  });
});
