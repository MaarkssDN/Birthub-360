import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: { lead: { updateMany: vi.fn() } },
}));
vi.mock('@/lib/prisma', () => ({ prisma: prismaMock }));

import { BITRIX_SYNCING_TTL_MS, reconcileStuckBitrixSyncs } from '../syncingTtl.js';

beforeEach(() => {
  vi.clearAllMocks();
  prismaMock.lead.updateMany.mockResolvedValue({ count: 0 });
});

describe('reconcileStuckBitrixSyncs — TTL do estado zumbi bitrixSyncStatus=syncing (cartão 620)', () => {
  it('marca como failed apenas leads com syncing expirado, bitrixLeadId nulo e escopo de tenant', async () => {
    prismaMock.lead.updateMany.mockResolvedValue({ count: 2 });
    const now = new Date('2026-12-19T12:00:00Z');

    const result = await reconcileStuckBitrixSyncs('org-1', BITRIX_SYNCING_TTL_MS, now);

    expect(result.reconciledCount).toBe(2);
    const call = prismaMock.lead.updateMany.mock.calls[0][0];
    expect(call.where).toEqual({
      organizationId: 'org-1',
      bitrixSyncStatus: 'syncing',
      bitrixLeadId: null,
      updatedAt: { lt: new Date(now.getTime() - BITRIX_SYNCING_TTL_MS) },
    });
    expect(call.data).toMatchObject({
      bitrixSyncStatus: 'failed',
      bitrixSyncError: expect.stringContaining('expirado por TTL'),
    });
  });

  it('respeita ttlMs customizado', async () => {
    const now = new Date('2026-12-19T12:00:00Z');
    await reconcileStuckBitrixSyncs('org-1', 60_000, now);

    const call = prismaMock.lead.updateMany.mock.calls[0][0];
    expect(call.where.updatedAt.lt).toEqual(new Date(now.getTime() - 60_000));
  });

  it('é idempotente: 2ª execução emite o mesmo updateMany condicional e não encontra candidatas', async () => {
    const now = new Date('2026-12-19T12:00:00Z');
    prismaMock.lead.updateMany
      .mockResolvedValueOnce({ count: 3 })
      .mockResolvedValueOnce({ count: 0 });

    const first = await reconcileStuckBitrixSyncs('org-1', BITRIX_SYNCING_TTL_MS, now);
    const second = await reconcileStuckBitrixSyncs('org-1', BITRIX_SYNCING_TTL_MS, now);

    expect(first.reconciledCount).toBe(3);
    expect(second.reconciledCount).toBe(0);
    expect(prismaMock.lead.updateMany.mock.calls[0][0].where).toEqual(
      prismaMock.lead.updateMany.mock.calls[1][0].where,
    );
  });
});
