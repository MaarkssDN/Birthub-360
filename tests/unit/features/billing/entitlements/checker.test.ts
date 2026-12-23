import { describe, it, expect, vi } from 'vitest';
import {
  EntitlementPlanCacheChecker,
  checkMonthlyAiTokenLimit,
  checkSeatLimit,
  isValidPlanEntitlements,
  type EntitlementCachePort,
  type PlanEntitlements,
} from '@/features/billing/entitlements/checker';

const valid: PlanEntitlements = {
  tenantId: 'org-1',
  planCode: 'PRO',
  maxSeats: 10,
  maxMonthlyAiTokens: 1000,
};

describe('entitlements fail-closed', () => {
  it('aceita entitlement válido do próprio tenant', () => {
    expect(isValidPlanEntitlements(valid, 'org-1')).toBe(true);
  });

  it('rejeita outro tenant, plano desconhecido e limites quebrados', () => {
    expect(isValidPlanEntitlements(valid, 'org-2')).toBe(false);
    expect(isValidPlanEntitlements({ ...valid, planCode: 'FREE' as never }, 'org-1')).toBe(false);
    expect(isValidPlanEntitlements({ ...valid, maxSeats: 0 }, 'org-1')).toBe(false);
    expect(isValidPlanEntitlements({ ...valid, maxMonthlyAiTokens: Number.NaN }, 'org-1')).toBe(false);
    expect(isValidPlanEntitlements(null, 'org-1')).toBe(false);
  });

  it('checkSeatLimit nega no limite e sem entitlement', () => {
    expect(checkSeatLimit(valid, 'org-1', 9).allowed).toBe(true);
    expect(checkSeatLimit(valid, 'org-1', 10)).toMatchObject({ allowed: false, reason: 'limite_atingido' });
    expect(checkSeatLimit(null, 'org-1', 0)).toMatchObject({ allowed: false, reason: 'entitlements_invalidos' });
    expect(checkSeatLimit(valid, 'org-1', -1)).toMatchObject({ allowed: false, reason: 'uso_invalido' });
  });

  it('checkMonthlyAiTokenLimit nega no limite e com uso inválido', () => {
    expect(checkMonthlyAiTokenLimit(valid, 'org-1', 999).allowed).toBe(true);
    expect(checkMonthlyAiTokenLimit(valid, 'org-1', 1000).allowed).toBe(false);
    expect(checkMonthlyAiTokenLimit(valid, 'org-1', Number.NaN).allowed).toBe(false);
  });

  it('cache de outro tenant é descartado e recarregado', async () => {
    const cache: EntitlementCachePort = {
      get: vi.fn().mockResolvedValue({ ...valid, tenantId: 'org-2' }),
      set: vi.fn().mockResolvedValue(undefined),
      del: vi.fn().mockResolvedValue(undefined),
    };
    const checker = new EntitlementPlanCacheChecker(cache, async () => valid);
    await expect(checker.getEntitlements('org-1')).resolves.toEqual(valid);
    expect(cache.del).toHaveBeenCalled();
  });

  it('loader inválido lança e não grava cache', async () => {
    const cache: EntitlementCachePort = {
      get: vi.fn().mockResolvedValue(null),
      set: vi.fn().mockResolvedValue(undefined),
      del: vi.fn().mockResolvedValue(undefined),
    };
    const checker = new EntitlementPlanCacheChecker(cache, async () => ({ ...valid, maxSeats: 0 }));
    await expect(checker.getEntitlements('org-1')).rejects.toThrow(/fail-closed/);
    expect(cache.set).not.toHaveBeenCalled();
  });

  it('upgrade inválido lança fail-closed e não grava cache', async () => {
    const cache: EntitlementCachePort = {
      get: vi.fn().mockResolvedValue(null),
      set: vi.fn().mockResolvedValue(undefined),
      del: vi.fn().mockResolvedValue(undefined),
    };
    const checker = new EntitlementPlanCacheChecker(cache, async () => valid);
    await expect(
      checker.invalidateAndRefreshOnPlanUpgrade('org-1', { ...valid, tenantId: 'org-2' }),
    ).rejects.toThrow(/fail-closed/);
    expect(cache.del).toHaveBeenCalled();
    expect(cache.set).not.toHaveBeenCalled();
  });

  it('upgrade válido invalida e pré-aquece o cache', async () => {
    const cache: EntitlementCachePort = {
      get: vi.fn().mockResolvedValue(null),
      set: vi.fn().mockResolvedValue(undefined),
      del: vi.fn().mockResolvedValue(undefined),
    };
    const upgraded = { ...valid, planCode: 'ENTERPRISE' as const, maxSeats: 50 };
    const checker = new EntitlementPlanCacheChecker(cache, async () => valid);
    await expect(checker.invalidateAndRefreshOnPlanUpgrade('org-1', upgraded)).resolves.toEqual(upgraded);
    expect(cache.set).toHaveBeenCalledWith('org-1:billing:entitlements', upgraded, 300);
  });

  it('upgrade sem entitlement informado recarrega pelo loader', async () => {
    const cache: EntitlementCachePort = {
      get: vi.fn().mockResolvedValue(null),
      set: vi.fn().mockResolvedValue(undefined),
      del: vi.fn().mockResolvedValue(undefined),
    };
    const checker = new EntitlementPlanCacheChecker(cache, async () => valid);
    await expect(checker.invalidateAndRefreshOnPlanUpgrade('org-1')).resolves.toEqual(valid);
    expect(cache.set).toHaveBeenCalledWith('org-1:billing:entitlements', valid, 300);
  });
});
