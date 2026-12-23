import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));
vi.mock('@/lib/audit/audit.service', () => ({ AuditService: { log: vi.fn() } }));
vi.mock('@/lib/async-context', () => ({
  requestContext: { run: async (_s: unknown, fn: () => unknown) => fn() },
}));
vi.mock('@/shared/middlewares/errorHandler', () => ({
  AppError: class extends Error {
    constructor(message: string, public statusCode: number) { super(message); }
  },
}));
vi.mock('../service/deals.js', () => ({
  findUnimportedBitrixDealIds: vi.fn(),
  importSelectedBitrixDeals: vi.fn(),
}));
vi.mock('../service/leads.js', () => ({
  findUnimportedBitrixLeadIds: vi.fn(),
  importSelectedBitrixLeads: vi.fn(),
}));
vi.mock('../service/metrics.js', () => ({ bitrixSyncFailuresTotal: { inc: vi.fn() } }));

const prismaMock = vi.hoisted(() => ({
  bitrixConnection: { findFirst: vi.fn() },
  bitrixSyncRule: {
    findFirst: vi.fn(),
    findMany: vi.fn(),
    create: vi.fn(),
    updateMany: vi.fn(),
    deleteMany: vi.fn(),
  },
  bitrixSyncLog: { create: vi.fn() },
  organization: { findMany: vi.fn() },
}));
vi.mock('@/lib/prisma', () => ({ prisma: prismaMock }));

import { createSyncRule, deleteSyncRule, setSyncRuleActive } from '../service/syncRules.js';

beforeEach(() => vi.clearAllMocks());

describe('regras de sync Bitrix — tenant e idempotência', () => {
  it('createSyncRule idempotente: regra idêntica existente é devolvida, sem duplicar', async () => {
    prismaMock.bitrixConnection.findFirst.mockResolvedValue({ id: 'conn-1' });
    const existing = { id: 'rule-1', source: 'lead', categoryId: null, stageId: null };
    prismaMock.bitrixSyncRule.findFirst.mockResolvedValue(existing);
    const rule = await createSyncRule('org-1', { connectionId: 'conn-1', source: 'lead' });
    expect(rule).toBe(existing);
    expect(prismaMock.bitrixSyncRule.create).not.toHaveBeenCalled();
    expect(prismaMock.bitrixSyncRule.findFirst).toHaveBeenCalledWith({
      where: expect.objectContaining({ organizationId: 'org-1', connectionId: 'conn-1' }),
    });
  });

  it('setSyncRuleActive escreve escopado por tenant e 404 se count=0', async () => {
    prismaMock.bitrixSyncRule.findFirst.mockResolvedValue({ id: 'rule-1', active: true });
    prismaMock.bitrixSyncRule.updateMany.mockResolvedValue({ count: 0 });
    await expect(setSyncRuleActive('org-1', 'rule-1', false)).rejects.toThrow('Regra não encontrada');
    expect(prismaMock.bitrixSyncRule.updateMany).toHaveBeenCalledWith({
      where: { id: 'rule-1', organizationId: 'org-1' },
      data: { active: false },
    });
  });

  it('deleteSyncRule apaga escopado por tenant', async () => {
    prismaMock.bitrixSyncRule.findFirst.mockResolvedValue({ id: 'rule-1', source: 'lead' });
    prismaMock.bitrixSyncRule.deleteMany.mockResolvedValue({ count: 1 });
    await deleteSyncRule('org-1', 'rule-1');
    expect(prismaMock.bitrixSyncRule.deleteMany).toHaveBeenCalledWith({
      where: { id: 'rule-1', organizationId: 'org-1' },
    });
  });
});
