import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * FIX-AGENDA-22: o findAll legado (tools de IA) divergia do repositório no
 * filtro de data não date-only — data inválida virava Invalid Date no
 * Prisma (500) e instante ISO recortava pelo fuso do servidor (UTC em
 * produção), não pelo dia civil de São Paulo.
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

describe('findAll legado — filtro de data', () => {
  it('data inválida é 400 sem consultar o Prisma', async () => {
    await expect(activityService.findAll('org-1', 'não-é-data')).rejects.toMatchObject({
      statusCode: 400,
    });
    expect(prismaMock.activity.findMany).not.toHaveBeenCalled();
  });

  it('instante ISO recorta pelo dia civil de São Paulo', async () => {
    prismaMock.activity.findMany.mockResolvedValue([]);
    prismaMock.activity.count.mockResolvedValue(0);

    // 2026-12-20T01:00Z = 19/12 22:00 em São Paulo: a janela é o dia 19 civil
    // (00:00 SP = 03:00Z), não o dia 20 do relógio UTC do servidor.
    await activityService.findAll('org-1', '2026-12-20T01:00:00.000Z');

    expect(prismaMock.activity.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          date: {
            gte: new Date('2026-12-19T03:00:00.000Z'),
            lt: new Date('2026-12-20T03:00:00.000Z'),
          },
        }),
      }),
    );
  });
});
