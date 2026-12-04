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

describe('reconcileStuckBitrixSyncs — TTL do estado zumbi bitrixSyncStatus=syncing (NX-E08)', () => {
  it('marca como failed apenas leads com syncing expirado (updatedAt <= cutoff), bitrixLeadId nulo e escopo de tenant', async () => {
    prismaMock.lead.updateMany.mockResolvedValue({ count: 2 });
    const before = Date.now();

    const result = await reconcileStuckBitrixSyncs('org-1');

    expect(result.reconciledCount).toBe(2);
    const call = prismaMock.lead.updateMany.mock.calls[0][0];
    expect(call.where).toMatchObject({
      organizationId: 'org-1',
      bitrixSyncStatus: 'syncing',
      bitrixLeadId: null,
    });
    // cutoff ≈ now - TTL (folga de 1s para o tempo de execução do teste)
    const cutoff = call.where.updatedAt.lte as Date;
    expect(cutoff.getTime()).toBeGreaterThanOrEqual(before - BITRIX_SYNCING_TTL_MS - 1000);
    expect(cutoff.getTime()).toBeLessThanOrEqual(Date.now() - BITRIX_SYNCING_TTL_MS + 1000);
    expect(call.data).toMatchObject({
      bitrixSyncStatus: 'failed',
      bitrixSyncError: expect.stringContaining('expirado por TTL'),
    });
  });

  it('respeita ttlMs customizado e funciona sem organizationId (varredura cross-tenant do tick)', async () => {
    await reconcileStuckBitrixSyncs(undefined, 60_000);

    const call = prismaMock.lead.updateMany.mock.calls[0][0];
    expect(call.where.organizationId).toBeUndefined();
    const cutoff = call.where.updatedAt.lte as Date;
    expect(Date.now() - cutoff.getTime()).toBeGreaterThanOrEqual(60_000);
    expect(Date.now() - cutoff.getTime()).toBeLessThan(60_000 + 5000);
  });

  it('é idempotente: rodar 2x emite o mesmo updateMany condicional — a segunda execução não encontra mais candidatas (where exige status=syncing)', async () => {
    // Tempo fixo: o `where.updatedAt.lte` é `new Date(Date.now() - ttlMs)` por chamada —
    // sem fake timers, dois Date.now() podem diferir por 1ms e o toEqual abaixo fica flaky.
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-04T12:00:00Z'));
    try {
      prismaMock.lead.updateMany
        .mockResolvedValueOnce({ count: 3 })
        .mockResolvedValueOnce({ count: 0 });

      const first = await reconcileStuckBitrixSyncs('org-1');
      const second = await reconcileStuckBitrixSyncs('org-1');

      expect(first.reconciledCount).toBe(3);
      expect(second.reconciledCount).toBe(0);
      expect(prismaMock.lead.updateMany).toHaveBeenCalledTimes(2);
      // Mesmo where nas duas chamadas — a idempotência vem do banco (status já não é 'syncing'),
      // não de estado em memória do processo.
      expect(prismaMock.lead.updateMany.mock.calls[0][0].where).toEqual(
        prismaMock.lead.updateMany.mock.calls[1][0].where,
      );
    } finally {
      vi.useRealTimers();
    }
  });
});
