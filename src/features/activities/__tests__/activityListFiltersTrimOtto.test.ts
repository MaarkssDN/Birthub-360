import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * FIX-AGENDA-30: leadId com bordas já aparava na listagem (FIX-19), mas
 * status/type seguiam crus — `?status= Pendente ` virava 400 falso no
 * controller e, no chamador interno/IA (repositório/serviço legado), o
 * filtro com bordas nunca casava e só-espaços virava recorte vazio
 * silencioso.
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

const { ActivityController } = await import('../presentation/ActivityController.js');
const { PrismaActivityRepository } = await import('../infra/PrismaActivityRepository.js');
const { activityService } = await import('../services/activity.service.js');

afterEach(() => {
  vi.clearAllMocks();
});

describe('filtros da listagem com bordas', () => {
  it('controller apara status/type antes do guard de enum e da consulta', async () => {
    const useCases = {
      findActivitiesRange: vi.fn().mockResolvedValue([]),
      findActivitiesPaginated: vi.fn().mockResolvedValue({ data: [], meta: {} }),
    };
    const controller = new ActivityController(useCases as never);
    const req = {
      user: { organizationId: 'org-1' },
      query: { status: '  Concluída  ', type: ' E-mail ' },
    } as never;
    const next = vi.fn();
    await controller.getActivities(req, { json: vi.fn() } as never, next);
    expect(next).not.toHaveBeenCalled();
    expect(useCases.findActivitiesPaginated).toHaveBeenCalledWith(
      'org-1',
      undefined,
      undefined,
      undefined,
      { leadId: undefined, status: 'Concluída', type: 'E-mail' },
    );
  });

  it('repositório apara leadId/status/type e rejeita só-espaços sem consultar', async () => {
    prismaMock.activity.findMany.mockResolvedValue([]);
    const repo = new PrismaActivityRepository();
    await repo.findRange('org-1', new Date('2026-12-01Z'), new Date('2026-12-31Z'), {
      leadId: '  lead-1  ',
      status: ' Pendente ' as never,
      type: ' Tarefa ' as never,
    });
    expect(prismaMock.activity.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ leadId: 'lead-1', status: 'Pendente', type: 'Tarefa' }),
      }),
    );
    vi.clearAllMocks();
    await expect(
      repo.findRange('org-1', new Date('2026-12-01Z'), new Date('2026-12-31Z'), {
        status: '   ' as never,
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(prismaMock.activity.findMany).not.toHaveBeenCalled();
  });

  it('serviço legado apara os filtros e rejeita leadId só-espaços sem consultar', async () => {
    prismaMock.activity.findMany.mockResolvedValue([]);
    prismaMock.activity.count.mockResolvedValue(0);
    await activityService.findAll('org-1', undefined, 1, 50, {
      leadId: ' lead-1 ',
      status: ' Concluída ' as never,
      type: ' E-mail ' as never,
    });
    expect(prismaMock.activity.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ leadId: 'lead-1', status: 'Concluida', type: 'Email' }),
      }),
    );
    vi.clearAllMocks();
    await expect(
      activityService.findAll('org-1', undefined, 1, 50, { leadId: '   ' }),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(prismaMock.activity.findMany).not.toHaveBeenCalled();
  });
});
