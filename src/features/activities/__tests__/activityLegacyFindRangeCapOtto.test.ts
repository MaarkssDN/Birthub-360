import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * FIX-AGENDA-24: o findRange legado não tinha o teto de 92 dias do
 * ActivityUseCases nem o take: 2000 do PrismaActivityRepository — um
 * intervalo de anos materializava a agenda inteira do tenant (com
 * lead/company/contact) numa resposta, sem limite de linhas.
 */
const prismaMock = {
  activity: {
    findMany: vi.fn(),
    count: vi.fn(),
  },
  $transaction: vi.fn(async (ops: unknown[]) => Promise.all(ops as Promise<unknown>[])),
};

vi.mock('../../../lib/prisma.js', () => ({
  prisma: prismaMock,
  runInTransaction: vi.fn(),
}));
vi.mock('../../automations/automation.engine.js', () => ({
  automationEngine: { handle: vi.fn() },
}));

const { activityService } = await import('../services/activity.service.js');

afterEach(() => {
  vi.clearAllMocks();
});

describe('findRange legado — teto de janela e de linhas', () => {
  it('intervalo maior que 92 dias é 400 sem consultar o Prisma', async () => {
    await expect(
      activityService.findRange('org-1', '2026-01-01T00:00:00Z', '2027-01-01T00:00:00Z'),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(prismaMock.activity.findMany).not.toHaveBeenCalled();
  });

  it('intervalo de exatamente 92 dias consulta com take: 2000', async () => {
    prismaMock.activity.findMany.mockResolvedValue([]);
    await activityService.findRange('org-1', '2026-12-01T00:00:00Z', '2027-03-03T00:00:00Z');

    expect(prismaMock.activity.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          organizationId: 'org-1',
          deletedAt: null,
          date: {
            gte: new Date('2026-12-01T00:00:00Z'),
            lt: new Date('2027-03-03T00:00:00Z'),
          },
        },
        take: 2000,
      }),
    );
  });
});
