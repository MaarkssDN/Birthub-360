import { describe, expect, it, vi } from 'vitest';
import { runDedupRetentionSweep } from '../../../../src/features/crm/jobs/dedupRetentionSweep.worker.js';

describe('runDedupRetentionSweep (Jade 1b passo 5 — expurgo snapshot, Olavo 15)', () => {
  it('expurga por organização e resume contagens sem tocar merge', async () => {
    const now = new Date('2026-12-13T04:30:00Z');
    const expire = vi.fn(async ({ organizationId }: { organizationId: string }) => ({
      expired: organizationId === 'org-a' ? 3 : 0,
    }));
    const results = await runDedupRetentionSweep({
      listOrganizationIds: async () => ['org-a', 'org-b'],
      expire: expire as never,
      now: () => now,
    });
    expect(results).toEqual([
      { organizationId: 'org-a', expired: 3 },
      { organizationId: 'org-b', expired: 0 },
    ]);
    expect(expire).toHaveBeenCalledWith({ organizationId: 'org-a', now });
    expect(expire).toHaveBeenCalledWith({ organizationId: 'org-b', now });
  });

  it('falha numa org não para as demais, mas o job falha no fim (sem sucesso falso)', async () => {
    const expire = vi.fn(async ({ organizationId }: { organizationId: string }) => {
      if (organizationId === 'org-a') throw new Error('db indisponível');
      return { expired: 1 };
    });
    await expect(
      runDedupRetentionSweep({
        listOrganizationIds: async () => ['org-a', 'org-b'],
        expire: expire as never,
      }),
    ).rejects.toThrow(/org-a/);
    expect(expire).toHaveBeenCalledTimes(2);
  });

  it('sem organizações, retorna vazio sem chamar o expurgo', async () => {
    const expire = vi.fn(async () => ({ expired: 0 }));
    const results = await runDedupRetentionSweep({
      listOrganizationIds: async () => [],
      expire: expire as never,
    });
    expect(results).toEqual([]);
    expect(expire).not.toHaveBeenCalled();
  });
});
