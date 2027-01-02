import { beforeEach, describe, expect, it, vi } from 'vitest';
import { requestContext } from '../../../../lib/async-context.js';

/**
 * FIX-DADOS-PERSISTENCIA-20261215 (Mara 10): a varredura semanal de duplicatas de Contact
 * agrupa por organização dentro do tenant (RLS) — estes testes travam (a) o isolamento por
 * tenant das consultas, (b) o filtro `not: null` no WHERE dos índices cegos (sem perder o
 * `deletedAt: null` nem a soma de grafias do FIX-DEDUP-41) e (c) o isolamento de falha por
 * organização: um tenant que falha não aborta a varredura dos demais nem descarta os
 * resultados já obtidos; falha de TODOS continua sendo falha do job (retry/DLQ).
 */

const { organizationFindManyMock, contactGroupByMock, groupByCalls } = vi.hoisted(() => ({
  organizationFindManyMock: vi.fn(),
  contactGroupByMock: vi.fn(),
  groupByCalls: [] as Array<{ tenantId?: string; bypassRls?: boolean; args: any }>,
}));

vi.mock('../../../../lib/prisma.js', () => ({
  prisma: {
    organization: {
      findMany: (...args: unknown[]) => organizationFindManyMock(...args),
    },
    contact: {
      groupBy: (args: any) => {
        const store = requestContext.getStore();
        groupByCalls.push({ tenantId: store?.tenantId, bypassRls: store?.bypassRls, args });
        return contactGroupByMock(args, store?.tenantId);
      },
    },
  },
}));

vi.mock('../../../../lib/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

vi.mock('../../../../lib/queue/redis.js', () => ({
  connection: {},
  queuesEnabled: false,
}));

vi.mock('../../../../lib/queue/metrics.js', () => ({
  registerQueueForMetrics: vi.fn(),
}));

vi.mock('../../../../lib/queue/deadLetter.js', () => ({
  isFinalAttempt: vi.fn(() => false),
  recordDeadLetter: vi.fn(),
}));

import { runDeduplicationJob } from '../deduplication.worker.js';

describe('runDeduplicationJob', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    groupByCalls.length = 0;
  });

  it('agrupa dentro do tenant de cada organização, com not:null no WHERE dos índices', async () => {
    organizationFindManyMock.mockResolvedValue([{ id: 'org-1' }, { id: 'org-2' }]);
    contactGroupByMock.mockImplementation(async (args: any) =>
      args.by[0] === 'emailIndex' ? [{ emailIndex: 'idx-a', _count: { emailIndex: 2 } }] : [],
    );

    const results = await runDeduplicationJob();

    expect(results).toEqual([
      { organizationId: 'org-1', duplicatesByEmail: 1, duplicatesByPhone: 0 },
      { organizationId: 'org-2', duplicatesByEmail: 1, duplicatesByPhone: 0 },
    ]);
    // 2 agregações por organização, sempre sob o tenant dela, nunca sob bypass.
    expect(groupByCalls).toHaveLength(4);
    for (const call of groupByCalls) {
      expect(call.bypassRls).toBeFalsy();
      expect(call.args.where.organizationId).toBe(call.tenantId);
      expect(call.args.where.deletedAt).toBeNull();
      const indexField = call.args.by[0];
      expect(call.args.where[indexField]).toEqual({ not: null });
    }
  });

  it('falha de uma organização não aborta as demais nem descarta resultados', async () => {
    organizationFindManyMock.mockResolvedValue([{ id: 'org-1' }, { id: 'org-2' }, { id: 'org-3' }]);
    contactGroupByMock.mockImplementation(async (_args: any, tenantId?: string) => {
      if (tenantId === 'org-2') throw new Error('timeout no tenant org-2');
      return [
        { emailIndex: 'idx-a', _count: { emailIndex: 2 } },
        { emailIndex: 'idx-b', _count: { emailIndex: 3 } },
      ];
    });

    const results = await runDeduplicationJob();

    expect(results.map((r) => r.organizationId)).toEqual(['org-1', 'org-3']);
    expect(results[0].duplicatesByEmail).toBe(2);
  });

  it('falha de todas as organizações continua sendo falha do job', async () => {
    organizationFindManyMock.mockResolvedValue([{ id: 'org-1' }]);
    contactGroupByMock.mockRejectedValue(new Error('banco indisponível'));

    await expect(runDeduplicationJob()).rejects.toThrow('banco indisponível');
  });

  it('preserva o FIX-DEDUP-41: soma grafias do mesmo índice e ignora índice só-invisível', async () => {
    organizationFindManyMock.mockResolvedValue([{ id: 'org-1' }]);
    contactGroupByMock.mockImplementation(async (args: any) =>
      args.by[0] === 'emailIndex'
        ? [
            { emailIndex: 'idx-a', _count: { emailIndex: 1 } },
            // mesma chave na grafia fullwidth: NFKC limpa para 'idx-a' e a soma vira duplicata
            { emailIndex: 'ｉｄｘ-ａ', _count: { emailIndex: 1 } },
            { emailIndex: '\u200B', _count: { emailIndex: 5 } },
            { emailIndex: 'idx-solo', _count: { emailIndex: 1 } },
          ]
        : [],
    );

    const results = await runDeduplicationJob();

    expect(results).toEqual([
      { organizationId: 'org-1', duplicatesByEmail: 1, duplicatesByPhone: 0 },
    ]);
  });

  it('sem organizações, retorna vazio sem consultar contatos', async () => {
    organizationFindManyMock.mockResolvedValue([]);

    await expect(runDeduplicationJob()).resolves.toEqual([]);
    expect(contactGroupByMock).not.toHaveBeenCalled();
  });
});
