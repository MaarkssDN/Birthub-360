import { describe, expect, it, vi } from 'vitest';
import { EntitlementPlanCacheChecker, type PlanEntitlements } from './checker.js';

function makeChecker(loaderImpl?: (tenantId: string) => Promise<PlanEntitlements>) {
  const store = new Map<string, PlanEntitlements>();
  const loader = vi.fn(
    loaderImpl ??
      (async (tenantId: string): Promise<PlanEntitlements> => ({
        tenantId,
        planCode: 'STARTER',
        maxSeats: 5,
        maxMonthlyAiTokens: 100_000,
      })),
  );
  const checker = new EntitlementPlanCacheChecker(
    {
      get: async (k) => store.get(k) ?? null,
      set: async (k, v) => {
        store.set(k, v);
      },
      del: async (k) => {
        store.delete(k);
      },
    },
    loader,
  );
  return { checker, store, loader };
}

describe('FIX-CRM-RECEITA-29 entitlements sem tenant/plano invisível ou fullwidth', () => {
  it('tenant em variante consulta e grava na chave limpa, sem duplicar loader', async () => {
    const { checker, store, loader } = makeChecker();

    const first = await checker.getEntitlements('ｔ-１\ufeff');
    const second = await checker.getEntitlements('t-1');

    expect(first).toEqual({
      tenantId: 't-1',
      planCode: 'STARTER',
      maxSeats: 5,
      maxMonthlyAiTokens: 100_000,
    });
    expect(second).toEqual(first);
    expect(loader).toHaveBeenCalledTimes(1);
    expect(loader).toHaveBeenCalledWith('t-1');
    expect([...store.keys()]).toEqual(['t-1:billing:entitlements']);
    expect(checker.buildCacheKey('ｔ-１\u200b')).toBe('t-1:billing:entitlements');
  });

  it('upgrade em variante invalida o plano limpo antigo e grava limites limpos', async () => {
    const { checker, store } = makeChecker();
    await checker.getEntitlements('t-1');

    const upgraded = await checker.invalidateAndRefreshOnPlanUpgrade('ｔ-１\u200b', {
      tenantId: 'ｔ-１\ufeff',
      planCode: 'ｅｎｔｅｒｐｒｉｓｅ' as PlanEntitlements['planCode'],
      maxSeats: '１００' as unknown as number,
      maxMonthlyAiTokens: '５００００００' as unknown as number,
    });

    expect(upgraded).toEqual({
      tenantId: 't-1',
      planCode: 'ENTERPRISE',
      maxSeats: 100,
      maxMonthlyAiTokens: 5_000_000,
    });
    expect([...store.keys()]).toEqual(['t-1:billing:entitlements']);
    expect((await checker.getEntitlements('t-1')).planCode).toBe('ENTERPRISE');
  });

  it('tenant só-invisível é erro visível sem consultar cache nem loader', async () => {
    const { checker, store, loader } = makeChecker();

    expect(() => checker.buildCacheKey('\u200b\ufeff')).toThrow(/tenantId é obrigatório/);
    await expect(checker.getEntitlements('\u200b')).rejects.toThrow(/tenantId é obrigatório/);
    await expect(checker.invalidateAndRefreshOnPlanUpgrade('\ufeff')).rejects.toThrow(
      /tenantId é obrigatório/,
    );
    expect(loader).not.toHaveBeenCalled();
    expect(store.size).toBe(0);
  });

  it('cache legado em variante normaliza; cache de outro tenant não é confiável', async () => {
    const { checker, store, loader } = makeChecker();
    store.set('t-1:billing:entitlements', {
      tenantId: 'ｔ-１\u200b',
      planCode: 'ｐｒｏ' as PlanEntitlements['planCode'],
      maxSeats: 25,
      maxMonthlyAiTokens: 1_000_000,
    });

    expect(await checker.getEntitlements('t-1')).toEqual({
      tenantId: 't-1',
      planCode: 'PRO',
      maxSeats: 25,
      maxMonthlyAiTokens: 1_000_000,
    });
    expect(loader).not.toHaveBeenCalled();

    store.set('t-1:billing:entitlements', {
      tenantId: 'outro-tenant',
      planCode: 'ENTERPRISE',
      maxSeats: 100,
      maxMonthlyAiTokens: 5_000_000,
    });
    expect((await checker.getEntitlements('t-1')).planCode).toBe('STARTER');
    expect(loader).toHaveBeenCalledWith('t-1');
  });
});
