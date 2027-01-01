/**
 * Apollo client (`parsePlanRestriction`) e organizationEnrich — payload fora do
 * contrato (pilha Elisa, item 3 dos restantes 18/12/2026). Mesmo padrão dos
 * demais providers: mocka `fetch`, sem rede real.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('../../../../../../src/lib/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

import {
  APOLLO_PLAN_RESTRICTED_CODE,
  parsePlanRestriction,
} from '../../../../../../src/features/prospecting/services/apollo/client.js';
import { enrichOrganizationByDomain } from '../../../../../../src/features/prospecting/services/apollo/organizationEnrich.js';
import { resetProviderRateLimitersForTests } from '../../../../../../src/features/prospecting/services/providerRateLimit.js';

function jsonResponse(status: number, body: unknown = {}): Response {
  return new Response(JSON.stringify(body), { status });
}

const originalEnv = { ...process.env };

beforeEach(() => {
  process.env.PROSPECTING_PROVIDER_MODE = 'hybrid';
  process.env.APOLLO_API_KEY = 'test-key';
  resetProviderRateLimitersForTests();
});

afterEach(() => {
  vi.unstubAllGlobals();
  process.env = { ...originalEnv };
});

describe('parsePlanRestriction — payload fora do contrato (pilha Elisa)', () => {
  it('só 403 com o código exato é restrição de plano', () => {
    expect(
      parsePlanRestriction(403, JSON.stringify({ error_code: APOLLO_PLAN_RESTRICTED_CODE })),
    ).toBe(true);
    expect(
      parsePlanRestriction(401, JSON.stringify({ error_code: APOLLO_PLAN_RESTRICTED_CODE })),
    ).toBe(false);
    expect(parsePlanRestriction(403, JSON.stringify({ error_code: 'OUTRO' }))).toBe(false);
    expect(parsePlanRestriction(403, JSON.stringify({ error_code: 42 }))).toBe(false);
    expect(parsePlanRestriction(403, 'null')).toBe(false);
    expect(parsePlanRestriction(403, '')).toBe(false);
  });

  it('corpo não-JSON contendo o código ainda é detectado (fallback textual)', () => {
    expect(parsePlanRestriction(403, `erro: ${APOLLO_PLAN_RESTRICTED_CODE}`)).toBe(true);
    expect(parsePlanRestriction(403, '<html>forbidden</html>')).toBe(false);
  });
});

describe('enrichOrganizationByDomain — payload fora do contrato (pilha Elisa)', () => {
  it('corpo nulo / organization fora do tipo vira organization null sem error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(200, null)));
    await expect(enrichOrganizationByDomain('empresa.com.br')).resolves.toEqual({
      organization: null,
    });

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(jsonResponse(200, { organization: 'oops' })),
    );
    await expect(enrichOrganizationByDomain('empresa.com.br')).resolves.toEqual({
      organization: null,
    });
  });

  it('organization objeto válido passa integral', async () => {
    const organization = { name: 'Empresa Real', primary_domain: 'empresa.com.br' };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(200, { organization })));
    await expect(enrichOrganizationByDomain('empresa.com.br')).resolves.toEqual({
      organization,
    });
  });
});
