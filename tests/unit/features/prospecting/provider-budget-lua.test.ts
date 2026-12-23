import { beforeEach, describe, expect, it, vi } from 'vitest';

const cacheEval = vi.hoisted(() => vi.fn(async () => 1));
const cacheGet = vi.hoisted(() => vi.fn(async () => 'abc'));
const findUnique = vi.hoisted(() =>
  vi.fn(async () => ({ monthlyProspectingBudgetUsd: 100 })),
);

vi.mock('prom-client', () => ({
  default: { Counter: class { inc = vi.fn(); } },
}));
vi.mock('../../../../src/lib/async-context.js', () => ({
  getTenantId: () => 'org-1',
}));
vi.mock('../../../../src/lib/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock('../../../../src/lib/prisma.js', () => ({
  prisma: { organization: { findUnique } },
}));
vi.mock('../../../../src/lib/queue/redis.js', () => ({
  redisConfigured: true,
  cacheConnection: {
    get: cacheGet,
    eval: cacheEval,
    incrbyfloat: vi.fn(async () => '1'),
    expire: vi.fn(async () => 1),
  },
}));
vi.mock('../../../../src/shared/middlewares/errorHandler.js', () => ({
  AppError: class extends Error {
    constructor(message: string, public statusCode = 500) {
      super(message);
    }
  },
}));

import {
  consumeProspectingProviderCredit,
  getOrgMonthProspectingCostUsd,
} from '../../../../src/features/prospecting/services/providerBudget.js';

beforeEach(() => {
  vi.clearAllMocks();
  cacheEval.mockResolvedValue(1);
  findUnique.mockResolvedValue({ monthlyProspectingBudgetUsd: 100 });
});

describe('providerBudget — débito atômico Redis', () => {
  it('script Lua converte INCRBYFLOAT com tonumber antes de comparar com o teto', async () => {
    await consumeProspectingProviderCredit('apollo', 'org-1');
    expect(cacheEval).toHaveBeenCalledTimes(1);
    const script = String(cacheEval.mock.calls[0][0]);
    expect(script).toContain("tonumber(redis.call('INCRBYFLOAT'");
    // TTL também no caminho bloqueado (chave criada pelo incremento não fica eterna)
    expect(script.match(/EXPIRE/g)).toHaveLength(2);
  });

  it('total cacheado corrompido é tratado como desconhecido', async () => {
    cacheGet.mockResolvedValue('abc');
    await expect(getOrgMonthProspectingCostUsd('org-1')).resolves.toBe(0);
    cacheGet.mockResolvedValue('-5');
    await expect(getOrgMonthProspectingCostUsd('org-1')).resolves.toBe(0);
  });
});
