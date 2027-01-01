import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * FIX-AGENDA-15: `findRange` ignorava leadId/status/type — o intervalo do
 * calendário devolvia a agenda inteira do período mesmo com filtro pedido.
 */
const prismaMock = {
  activity: { findMany: vi.fn() },
};

vi.mock('../../../lib/prisma.js', () => ({ prisma: prismaMock }));

const { PrismaActivityRepository } = await import('../infra/PrismaActivityRepository.js');
const { toPrismaActivityStatus, toPrismaActivityType } = await import('../../../lib/enumMap.js');

afterEach(() => {
  vi.clearAllMocks();
});

describe('PrismaActivityRepository.findRange — filtros do intervalo', () => {
  it('aplica leadId/status/type (mapeados) junto do tenant e da janela', async () => {
    prismaMock.activity.findMany.mockResolvedValue([]);
    const repo = new PrismaActivityRepository();
    const from = new Date('2026-12-01T00:00:00Z');
    const to = new Date('2026-12-31T00:00:00Z');

    await repo.findRange('org-1', from, to, {
      leadId: 'lead-1',
      status: 'Pendente',
      type: 'Tarefa',
    });

    expect(prismaMock.activity.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          organizationId: 'org-1',
          deletedAt: null,
          date: { gte: from, lt: to },
          leadId: 'lead-1',
          status: toPrismaActivityStatus('Pendente'),
          type: toPrismaActivityType('Tarefa'),
        },
      }),
    );
  });

  it('sem filtros mantém só tenant + janela (lembretes/iCal internos)', async () => {
    prismaMock.activity.findMany.mockResolvedValue([]);
    const repo = new PrismaActivityRepository();
    const from = new Date('2026-12-01T00:00:00Z');
    const to = new Date('2026-12-31T00:00:00Z');

    await repo.findRange('org-1', from, to);

    const arg = prismaMock.activity.findMany.mock.calls[0][0] as {
      where: Record<string, unknown>;
    };
    expect(arg.where).toEqual({
      organizationId: 'org-1',
      deletedAt: null,
      date: { gte: from, lt: to },
    });
  });

  it('status fora do enum é 400 sem consultar', async () => {
    const repo = new PrismaActivityRepository();
    await expect(
      repo.findRange('org-1', new Date(), new Date(), { status: 'Feita' as never }),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(prismaMock.activity.findMany).not.toHaveBeenCalled();
  });
});
