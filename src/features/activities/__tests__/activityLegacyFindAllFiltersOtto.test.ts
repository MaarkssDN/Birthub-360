import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * FIX-AGENDA-23: o findAll legado (tools de IA) não validava status/type
 * como o PrismaActivityRepository — rótulo inválido mapeava para undefined
 * e o Prisma ignorava o filtro em silêncio, devolvendo a agenda inteira
 * como se o recorte tivesse sido aplicado.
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

describe('findAll legado — filtros status/type', () => {
  it('status inválido é 400 sem consultar o Prisma', async () => {
    await expect(
      activityService.findAll('org-1', undefined, 1, 50, { status: 'Feita' as never }),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(prismaMock.activity.findMany).not.toHaveBeenCalled();
  });

  it('type inválido é 400 sem consultar o Prisma', async () => {
    await expect(
      activityService.findAll('org-1', undefined, 1, 50, { type: 'Videochamada' as never }),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(prismaMock.activity.findMany).not.toHaveBeenCalled();
  });

  it('status/type válidos seguem filtrando pelo identificador do enum', async () => {
    prismaMock.activity.findMany.mockResolvedValue([]);
    prismaMock.activity.count.mockResolvedValue(0);

    await activityService.findAll('org-1', undefined, 1, 50, {
      status: 'Concluída',
      type: 'E-mail',
    });

    expect(prismaMock.activity.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ status: 'Concluida', type: 'Email' }),
      }),
    );
  });
});
