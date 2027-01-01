import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * FIX-AGENDA-36: a FIX-34 limpou leadId/status/type da listagem, mas
 * date/from/to/page/limit/withinHours seguiam crus — data copiada em
 * largura total/com invisível virava 400 falso (ou recorte ignorado) e
 * page/withinHours fullwidth não casavam com o número real.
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
const { ActivityUseCases } = await import('../application/ActivityUseCases.js');
const { PrismaActivityRepository } = await import('../infra/PrismaActivityRepository.js');
const { activityService } = await import('../services/activity.service.js');

afterEach(() => {
  vi.clearAllMocks();
});

describe('datas/paginação da listagem com artefato de cópia', () => {
  it('controller limpa date/page/limit fullwidth/invisível antes de consultar', async () => {
    const useCases = {
      findActivitiesRange: vi.fn().mockResolvedValue([]),
      findActivitiesPaginated: vi.fn().mockResolvedValue({ data: [], meta: {} }),
    };
    const controller = new ActivityController(useCases as never);
    const next = vi.fn();
    await controller.getActivities(
      {
        user: { organizationId: 'org-1' },
        query: { date: '２０２６-１２-１９\u200b', page: '２', limit: '\ufeff５０' },
      } as never,
      { json: vi.fn() } as never,
      next,
    );
    expect(next).not.toHaveBeenCalled();
    expect(useCases.findActivitiesPaginated).toHaveBeenCalledWith('org-1', '2026-12-19', 2, 50, {
      leadId: undefined,
      status: undefined,
      type: undefined,
    });
  });

  it('controller limpa from/to e rejeita data só-invisível sem consultar', async () => {
    const useCases = {
      findActivitiesRange: vi.fn().mockResolvedValue([]),
      findActivitiesPaginated: vi.fn().mockResolvedValue({ data: [], meta: {} }),
    };
    const controller = new ActivityController(useCases as never);
    const next = vi.fn();
    await controller.getActivities(
      {
        user: { organizationId: 'org-1' },
        query: { from: '２０２６-１２-０１Ｔ００:００:００Ｚ', to: '2026-12-31T00:00:00Z\u200b' },
      } as never,
      { json: vi.fn() } as never,
      next,
    );
    expect(next).not.toHaveBeenCalled();
    expect(useCases.findActivitiesRange).toHaveBeenCalledWith(
      'org-1',
      '2026-12-01T00:00:00Z',
      '2026-12-31T00:00:00Z',
      { leadId: undefined, status: undefined, type: undefined },
    );
    vi.clearAllMocks();
    for (const query of [{ date: '\u200b\ufeff' }, { page: '\u00ad' }, { limit: '\u200b' }]) {
      const badNext = vi.fn();
      await controller.getActivities(
        { user: { organizationId: 'org-1' }, query } as never,
        { json: vi.fn() } as never,
        badNext,
      );
      expect(badNext).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
    }
    expect(useCases.findActivitiesPaginated).not.toHaveBeenCalled();
  });

  it('controller limpa withinHours fullwidth dos lembretes', async () => {
    const useCases = { findDueReminders: vi.fn().mockResolvedValue([]) };
    const controller = new ActivityController(useCases as never);
    const next = vi.fn();
    await controller.getReminders(
      {
        user: { organizationId: 'org-1', name: 'Maria', email: 'maria@x.com' },
        query: { withinHours: '２４\u200b' },
      } as never,
      { json: vi.fn() } as never,
      next,
    );
    expect(next).not.toHaveBeenCalled();
    expect(useCases.findDueReminders).toHaveBeenCalledWith('org-1', 'Maria', 24);
  });

  it('use cases limpam o intervalo e rejeitam data só-invisível', async () => {
    const repo = { findRange: vi.fn().mockResolvedValue([]) };
    const useCases = new ActivityUseCases(repo as never);
    await useCases.findActivitiesRange(
      'org-1',
      '２０２６-１２-０１T00:00:00Z',
      '2026-12-31T00:00:00Z\u200b',
    );
    expect(repo.findRange).toHaveBeenCalledWith(
      'org-1',
      new Date('2026-12-01T00:00:00Z'),
      new Date('2026-12-31T00:00:00Z'),
      undefined,
    );
    await expect(useCases.findActivitiesPaginated('org-1', '\u200b\ufeff')).rejects.toMatchObject({
      statusCode: 400,
    });
  });

  it('repositório limpa a data do recorte e rejeita só-invisível sem consultar', async () => {
    prismaMock.activity.findMany.mockResolvedValue([]);
    prismaMock.activity.count.mockResolvedValue(0);
    const repo = new PrismaActivityRepository();
    await repo.findAllPaginated('org-1', '２０２６-１２-１９\u200b', 1, 50, {});
    const where = prismaMock.activity.findMany.mock.calls[0][0].where;
    expect(where.date.gte).toBeInstanceOf(Date);
    expect(where.date.lt.getTime()).toBeGreaterThan(where.date.gte.getTime());
    vi.clearAllMocks();
    await expect(repo.findAllWithFilters('org-1', '\u200b\ufeff')).rejects.toMatchObject({
      statusCode: 400,
    });
    expect(prismaMock.activity.findMany).not.toHaveBeenCalled();
  });

  it('serviço legado limpa data/intervalo e rejeita só-invisível sem consultar', async () => {
    prismaMock.activity.findMany.mockResolvedValue([]);
    prismaMock.activity.count.mockResolvedValue(0);
    await activityService.findAll('org-1', '\ufeff２０２６-１２-１９', 1, 50, {});
    const where = prismaMock.activity.findMany.mock.calls[0][0].where;
    expect(where.date.gte).toBeInstanceOf(Date);
    await activityService.findRange(
      'org-1',
      '２０２６-１２-０１T00:00:00Z',
      '2026-12-31T00:00:00Z\u200b',
    );
    vi.clearAllMocks();
    await expect(activityService.findAll('org-1', '\u00ad', 1, 50, {})).rejects.toMatchObject({
      statusCode: 400,
    });
    expect(prismaMock.activity.findMany).not.toHaveBeenCalled();
  });
});
