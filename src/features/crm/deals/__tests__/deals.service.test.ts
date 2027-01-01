import { describe, expect, it, vi } from 'vitest';
import { type DealRecord, type DealRepositoryPort, DealsService } from '../deals.service.js';

function record(overrides: Partial<DealRecord> = {}): DealRecord {
  return {
    id: 'deal-1',
    tenantId: 'tenant-1',
    title: 'Deal',
    stageId: 'proposal',
    valueCents: 100_000,
    version: 3,
    updatedAt: new Date('2026-12-16T00:00:00Z'),
    ...overrides,
  };
}

function makeService(updated: DealRecord | null = record()) {
  const repo: DealRepositoryPort = {
    findById: vi.fn(),
    updateIfVersionMatches: vi.fn().mockResolvedValue(updated),
    runInTransaction: vi.fn(async (fn) => fn(repo)),
  };
  return { service: new DealsService(repo), repo };
}

describe('[40 · Ravi] DealsService — sem falso sucesso', () => {
  it('normaliza IDs e patch antes de gravar', async () => {
    const { service, repo } = makeService();
    await service.updateDealWithOptimisticLock({
      tenantId: ' tenant-1 ',
      dealId: ' deal-1 ',
      expectedVersion: 2,
      patch: { title: '  Novo título  ', stageId: ' proposal ' },
    });
    expect(repo.updateIfVersionMatches).toHaveBeenCalledWith({
      tenantId: 'tenant-1',
      dealId: 'deal-1',
      expectedVersion: 2,
      patch: { title: 'Novo título', stageId: 'proposal' },
    });
  });

  it('rejeita campo desconhecido no patch sem gravar nem queimar version', async () => {
    const { service, repo } = makeService();
    await expect(
      service.updateDealWithOptimisticLock({
        tenantId: 'tenant-1',
        dealId: 'deal-1',
        expectedVersion: 2,
        patch: { ownerId: 'user-9' } as never,
      }),
    ).rejects.toThrow(/Patch de Deal inválido/);
    expect(repo.updateIfVersionMatches).not.toHaveBeenCalled();
  });

  it('rejeita registro retornado de outro tenant ou sem incremento de version', async () => {
    const foreign = makeService(record({ tenantId: 'tenant-2' }));
    await expect(
      foreign.service.updateDealWithOptimisticLock({
        tenantId: 'tenant-1',
        dealId: 'deal-1',
        expectedVersion: 2,
        patch: { valueCents: 1 },
      }),
    ).rejects.toThrow(/inconsistente/);

    const stale = makeService(record({ version: 2 }));
    await expect(
      stale.service.updateDealWithOptimisticLock({
        tenantId: 'tenant-1',
        dealId: 'deal-1',
        expectedVersion: 2,
        patch: { valueCents: 1 },
      }),
    ).rejects.toThrow(/inconsistente/);
  });

  it('lote detecta duplicado após normalização de espaços', async () => {
    const { service, repo } = makeService();
    await expect(
      service.batchUpdateDealStagesAtomically({
        tenantId: 'tenant-1',
        targetStageId: 'proposal',
        deals: [
          { dealId: 'deal-1', expectedVersion: 2 },
          { dealId: ' deal-1 ', expectedVersion: 2 },
        ],
      }),
    ).rejects.toThrow(/duplicado/);
    expect(repo.runInTransaction).not.toHaveBeenCalled();
  });

  it('FIX-CRM-RECEITA-13: id/stageId de cópia normalizam; só-invisível rejeita sem gravar', async () => {
    const { service, repo } = makeService();
    await service.updateDealWithOptimisticLock({
      tenantId: 'ｔｅｎａｎｔ-１',
      dealId: 'deal\u200b-1',
      expectedVersion: 2,
      patch: { title: '\u200bNovo título\ufeff', stageId: 'ｐｒｏｐｏｓａｌ' },
    });
    expect(repo.updateIfVersionMatches).toHaveBeenCalledWith({
      tenantId: 'tenant-1',
      dealId: 'deal-1',
      expectedVersion: 2,
      patch: { title: 'Novo título', stageId: 'proposal' },
    });

    const blank = makeService();
    await expect(
      blank.service.updateDealWithOptimisticLock({
        tenantId: '\u200b\ufeff',
        dealId: 'deal-1',
        expectedVersion: 2,
        patch: { title: '\u200b\ufeff' },
      }),
    ).rejects.toThrow(/obrigatório|inválido/);
    expect(blank.repo.updateIfVersionMatches).not.toHaveBeenCalled();
  });

  it('FIX-CRM-RECEITA-19: chave do patch de cópia casa o campo; duplicada divergente rejeita', async () => {
    const { service, repo } = makeService();
    await service.updateDealWithOptimisticLock({
      tenantId: 'tenant-1',
      dealId: 'deal-1',
      expectedVersion: 2,
      patch: {
        ｔｉｔｌｅ: 'Novo título',
        'stageId\u200b': 'ｐｒｏｐｏｓａｌ',
        ｖａｌｕｅＣｅｎｔｓ: 150_000,
      } as never,
    });
    expect(repo.updateIfVersionMatches).toHaveBeenCalledWith({
      tenantId: 'tenant-1',
      dealId: 'deal-1',
      expectedVersion: 2,
      patch: { title: 'Novo título', stageId: 'proposal', valueCents: 150_000 },
    });

    const dup = makeService();
    await expect(
      dup.service.updateDealWithOptimisticLock({
        tenantId: 'tenant-1',
        dealId: 'deal-1',
        expectedVersion: 2,
        patch: { title: 'A', ｔｉｔｌｅ: 'B' } as never,
      }),
    ).rejects.toThrow(/duplicado/);
    expect(dup.repo.updateIfVersionMatches).not.toHaveBeenCalled();
  });
});
