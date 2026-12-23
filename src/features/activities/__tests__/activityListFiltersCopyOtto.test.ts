import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * FIX-AGENDA-34: a FIX-30 aparou bordas dos filtros da listagem, mas
 * artefato de cópia invisível/fullwidth seguia cru — `status=Pendente\u200b`
 * e `type=Ｅ-ｍａｉｌ` viravam 400 falso, `leadId` fullwidth/invisível
 * nunca casava (recorte vazio silencioso) e filtro só-invisível passava
 * pelo trim como se fosse valor.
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

describe('filtros da listagem com artefato de cópia', () => {
  it('controller limpa invisível/fullwidth de leadId/status/type antes do guard e da consulta', async () => {
    const useCases = {
      findActivitiesRange: vi.fn().mockResolvedValue([]),
      findActivitiesPaginated: vi.fn().mockResolvedValue({ data: [], meta: {} }),
    };
    const controller = new ActivityController(useCases as never);
    const req = {
      user: { organizationId: 'org-1' },
      query: {
        leadId: '\ufeffｌｅａｄ\u200b-１ ',
        status: 'Ｐｅｎｄｅｎｔｅ\u200b',
        type: 'Ｅ－ｍａｉｌ',
      },
    } as never;
    const next = vi.fn();
    await controller.getActivities(req, { json: vi.fn() } as never, next);
    expect(next).not.toHaveBeenCalled();
    expect(useCases.findActivitiesPaginated).toHaveBeenCalledWith(
      'org-1',
      undefined,
      undefined,
      undefined,
      { leadId: 'lead-1', status: 'Pendente', type: 'E-mail' },
    );
  });

  it('controller rejeita filtro só-invisível sem consultar', async () => {
    const useCases = {
      findActivitiesRange: vi.fn().mockResolvedValue([]),
      findActivitiesPaginated: vi.fn().mockResolvedValue({ data: [], meta: {} }),
    };
    const controller = new ActivityController(useCases as never);
    for (const query of [{ leadId: '\u200b\ufeff' }, { status: '\u00ad' }, { type: '\u200b' }]) {
      const next = vi.fn();
      await controller.getActivities(
        { user: { organizationId: 'org-1' }, query } as never,
        { json: vi.fn() } as never,
        next,
      );
      expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
    }
    expect(useCases.findActivitiesPaginated).not.toHaveBeenCalled();
    expect(useCases.findActivitiesRange).not.toHaveBeenCalled();
  });

  it('repositório limpa os filtros e rejeita só-invisível sem consultar', async () => {
    prismaMock.activity.findMany.mockResolvedValue([]);
    const repo = new PrismaActivityRepository();
    await repo.findRange('org-1', new Date('2026-12-01Z'), new Date('2026-12-31Z'), {
      leadId: 'ｌｅａｄ-１',
      status: 'Conclu\u200bída' as never,
      type: 'Ｔａｒｅｆａ' as never,
    });
    expect(prismaMock.activity.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ leadId: 'lead-1', status: 'Concluida', type: 'Tarefa' }),
      }),
    );
    vi.clearAllMocks();
    await expect(
      repo.findRange('org-1', new Date('2026-12-01Z'), new Date('2026-12-31Z'), {
        leadId: '\u200b\ufeff',
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(prismaMock.activity.findMany).not.toHaveBeenCalled();
  });

  it('serviço legado limpa os filtros e rejeita só-invisível sem consultar', async () => {
    prismaMock.activity.findMany.mockResolvedValue([]);
    prismaMock.activity.count.mockResolvedValue(0);
    await activityService.findAll('org-1', undefined, 1, 50, {
      leadId: '\ufefflead\u200b-1',
      status: 'Ｅｍ ａｎｄａｍｅｎｔｏ' as never,
      type: 'Ｌｉｇａçãｏ' as never,
    });
    expect(prismaMock.activity.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          leadId: 'lead-1',
          status: 'Em_andamento',
          type: 'Ligacao',
        }),
      }),
    );
    vi.clearAllMocks();
    await expect(
      activityService.findAll('org-1', undefined, 1, 50, { status: '\u200b' as never }),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(prismaMock.activity.findMany).not.toHaveBeenCalled();
  });
});
