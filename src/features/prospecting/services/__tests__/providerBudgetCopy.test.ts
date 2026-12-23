import { beforeEach, describe, expect, it, vi } from 'vitest';

const findUniqueMock = vi.fn();
vi.mock('../../../../lib/prisma.js', () => ({
  prisma: {
    organization: {
      findUnique: (...args: unknown[]) => findUniqueMock(...args),
    },
  },
}));

vi.mock('../../../../lib/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

vi.mock('../../../../lib/queue/redis.js', () => ({
  redisConfigured: false,
  cacheConnection: {
    get: vi.fn(),
    incrbyfloat: vi.fn(),
    expire: vi.fn(),
    eval: vi.fn(),
  },
}));

import { requestContext } from '../../../../lib/async-context.js';
import {
  __resetProspectingBudgetForTests,
  assertProspectingBudgetNotExceeded,
  consumeProspectingProviderCredit,
  getCostPerCallUsd,
  getOrgMonthProspectingCostUsd,
  ProspectingBudgetExceededError,
  recordProspectingProviderSpend,
} from '../providerBudget.js';

function mockOrgBudget(byOrgId: Record<string, unknown>): void {
  findUniqueMock.mockImplementation(async ({ where }: { where: { id: string } }) => {
    if (!(where.id in byOrgId)) return null;
    return { monthlyProspectingBudgetUsd: byOrgId[where.id] };
  });
}

describe('providerBudget — cópia fullwidth/invisível (FIX-PROSPECCAO-53)', () => {
  beforeEach(() => {
    __resetProspectingBudgetForTests();
    findUniqueMock.mockReset();
  });

  it('tenant em variante debita e bloqueia na mesma chave/teto da forma limpa', async () => {
    mockOrgBudget({ 'org-1': 10 });
    await recordProspectingProviderSpend('apollo', 6, 'ｏｒｇ-１\ufeff');
    await recordProspectingProviderSpend('apollo', 4, 'org-1');

    expect(await getOrgMonthProspectingCostUsd('ｏｒｇ-１')).toBe(10);
    await expect(
      requestContext.run({ tenantId: 'ｏｒｇ-１\u200b' }, () =>
        assertProspectingBudgetNotExceeded('apollo'),
      ),
    ).rejects.toBeInstanceOf(ProspectingBudgetExceededError);
    expect(findUniqueMock).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'org-1' } }),
    );
  });

  it('tenant só-invisível vale ausente: não consulta teto nem debita fantasma', async () => {
    mockOrgBudget({ 'org-1': 10 });
    await recordProspectingProviderSpend('apollo', 5, '\u200b\ufeff');
    await consumeProspectingProviderCredit('apollo', '\u200b');
    await expect(
      requestContext.run({ tenantId: '\ufeff' }, () =>
        assertProspectingBudgetNotExceeded('apollo'),
      ),
    ).resolves.toBeUndefined();
    expect(findUniqueMock).not.toHaveBeenCalled();
    expect(await getOrgMonthProspectingCostUsd('\u200b')).toBe(0);
  });

  it('provider e custo/env em variante casam o domínio e o valor limpo', async () => {
    expect(
      getCostPerCallUsd(
        'ａｐｏｌｌｏ' as never,
        {
          PROSPECTING_APOLLO_COST_PER_CALL_USD: '０．０５',
        } as NodeJS.ProcessEnv,
      ),
    ).toBe(0.05);
    expect(
      getCostPerCallUsd('hunter', {
        PROSPECTING_HUNTER_COST_PER_CALL_USD: '\u200b',
      } as NodeJS.ProcessEnv),
    ).toBe(0.02);

    mockOrgBudget({ 'org-2': '１０' });
    await recordProspectingProviderSpend('apollo', '１０' as never, 'org-2');
    expect(await getOrgMonthProspectingCostUsd('org-2')).toBe(10);
    await expect(
      requestContext.run({ tenantId: 'org-2' }, () =>
        assertProspectingBudgetNotExceeded('ａｐｏｌｌｏ' as never),
      ),
    ).rejects.toBeInstanceOf(ProspectingBudgetExceededError);
  });

  it('débito atômico com tenant/provider em variante respeita o teto limpo', async () => {
    mockOrgBudget({ 'org-3': 0.01 });
    await consumeProspectingProviderCredit('ａｐｏｌｌｏ' as never, 'ｏｒｇ-３');
    expect(await getOrgMonthProspectingCostUsd('org-3')).toBeCloseTo(0.01);
    await expect(consumeProspectingProviderCredit('apollo', 'org-3')).rejects.toBeInstanceOf(
      ProspectingBudgetExceededError,
    );
  });
});
