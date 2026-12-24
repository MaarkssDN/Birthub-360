import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * FIX-AGENDA-37: leadId/filtros/campos máquina já limpavam artefato de
 * cópia, mas o `id` da própria atividade seguia cru em update/delete/
 * snooze (use case e serviço legado) — id copiado em largura total ou
 * com invisível nunca casava o registro limpo e virava 404 falso, e id
 * só-invisível ia ao banco como se fosse valor.
 */
const prismaMock = {
  activity: {
    findFirst: vi.fn(),
    findFirstOrThrow: vi.fn(),
    updateMany: vi.fn(),
  },
};

vi.mock('../../../lib/prisma.js', () => ({
  prisma: prismaMock,
  runInTransaction: vi.fn(),
}));
vi.mock('../../automations/automation.engine.js', () => ({
  automationEngine: { handle: vi.fn() },
}));

const { ActivityUseCases } = await import('../application/ActivityUseCases.js');
const { activityService } = await import('../services/activity.service.js');

afterEach(() => {
  vi.clearAllMocks();
});

describe('id da atividade com artefato de cópia', () => {
  it('use case limpa id fullwidth/invisível em update/delete/snooze', async () => {
    const repository = {
      updateWithTimeline: vi.fn().mockResolvedValue({ id: 'act-1' }),
      delete: vi.fn().mockResolvedValue(undefined),
      findById: vi.fn().mockResolvedValue({ id: 'act-1', status: 'Pendente' }),
    };
    const useCases = new ActivityUseCases(repository as never);

    await useCases.updateActivity('org-1', 'ａｃｔ-１', { status: 'Concluída' } as never);
    expect(repository.updateWithTimeline).toHaveBeenCalledWith(
      'org-1',
      'act-1',
      expect.objectContaining({ status: 'Concluída' }),
    );

    await useCases.deleteActivity('org-1', 'act\u200b-1');
    expect(repository.delete).toHaveBeenCalledWith('org-1', 'act-1');

    await useCases.snoozeActivity('org-1', '\ufeffact-1', 'tomorrow');
    expect(repository.findById).toHaveBeenCalledWith('org-1', 'act-1');
    expect(repository.updateWithTimeline).toHaveBeenLastCalledWith(
      'org-1',
      'act-1',
      expect.objectContaining({ status: 'Pendente' }),
    );
  });

  it('use case rejeita id só-invisível sem consultar o repositório', async () => {
    const repository = {
      updateWithTimeline: vi.fn(),
      delete: vi.fn(),
      findById: vi.fn(),
    };
    const useCases = new ActivityUseCases(repository as never);

    await expect(
      useCases.updateActivity('org-1', '\u200b\ufeff', { status: 'Concluída' } as never),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(useCases.deleteActivity('org-1', ' \u200b ')).rejects.toMatchObject({
      statusCode: 400,
    });
    await expect(useCases.snoozeActivity('org-1', '\u200b', 'tomorrow')).rejects.toMatchObject({
      statusCode: 400,
    });
    expect(repository.updateWithTimeline).not.toHaveBeenCalled();
    expect(repository.delete).not.toHaveBeenCalled();
    expect(repository.findById).not.toHaveBeenCalled();
  });

  it('serviço legado limpa id fullwidth/invisível em update/delete', async () => {
    prismaMock.activity.findFirst.mockResolvedValue({
      id: 'act-1',
      type: 'TASK',
      status: 'PENDING',
      owner: 'Ana',
      leadId: 'lead-1',
    });
    prismaMock.activity.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.activity.findFirstOrThrow.mockResolvedValue({
      id: 'act-1',
      type: 'TASK',
      status: 'PENDING',
    });

    await activityService.delete('org-1', 'ａｃｔ\u200b-１');
    expect(prismaMock.activity.findFirst).toHaveBeenCalledWith({
      where: { id: 'act-1', organizationId: 'org-1', deletedAt: null },
    });
    expect(prismaMock.activity.updateMany).toHaveBeenCalledWith({
      where: { id: 'act-1', organizationId: 'org-1', deletedAt: null },
      data: { deletedAt: expect.any(Date) },
    });

    await expect(
      activityService.update('org-1', '\u200b\ufeff', { status: 'Concluída' } as never),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(activityService.delete('org-1', '\u200b')).rejects.toMatchObject({
      statusCode: 400,
    });
  });
});
