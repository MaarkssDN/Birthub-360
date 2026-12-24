import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * FIX-AGENDA-46: use case/serviço legado limpam tenant/id (FIX-AGENDA-37/45)
 * e o schema limpa a escrita (FIX-AGENDA-33/35), mas a fronteira do
 * adaptador Prisma seguia crua para chamador direto: tenant/id/leadId
 * fullwidth/invisível consultavam fantasma (lista vazia/404 falso, lead
 * "não encontrado"), type/status em variante mapeavam para undefined no
 * enum e owner/time em variante gravavam incasáveis. Só-invisível passava
 * como presente em todos.
 */
const prismaMock = {
  activity: {
    findMany: vi.fn(),
    findFirst: vi.fn(),
    findFirstOrThrow: vi.fn(),
    count: vi.fn(),
    create: vi.fn(),
    updateMany: vi.fn(),
  },
  lead: { findFirst: vi.fn() },
  timelineEvent: { create: vi.fn() },
  $transaction: vi.fn(async (ops: unknown[]) => Promise.all(ops as Promise<unknown>[])),
};

vi.mock('../../../lib/prisma.js', () => ({
  prisma: prismaMock,
  runInTransaction: vi.fn(),
}));

const { PrismaActivityRepository } = await import('../infra/PrismaActivityRepository.js');

afterEach(() => {
  vi.clearAllMocks();
});

describe('FIX-AGENDA-46 fronteira do repositório com artefato de cópia', () => {
  it('leitura limpa tenant/id; só-invisível é 400 sem consultar', async () => {
    prismaMock.activity.findMany.mockResolvedValue([]);
    prismaMock.activity.findFirst.mockResolvedValue(null);
    const repo = new PrismaActivityRepository();

    await repo.findRange('ｏｒｇ-１\u200b', new Date('2026-12-01Z'), new Date('2026-12-31Z'));
    expect(prismaMock.activity.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ organizationId: 'org-1' }) }),
    );

    await repo.findById('ｏｒｇ-１\ufeff', 'ａｃｔ\u200b-１');
    expect(prismaMock.activity.findFirst).toHaveBeenCalledWith({
      where: { id: 'act-1', organizationId: 'org-1', deletedAt: null },
    });

    vi.clearAllMocks();
    await expect(
      repo.findRange('\u200b\ufeff', new Date('2026-12-01Z'), new Date('2026-12-31Z')),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(repo.findById('org-1', '\u200b')).rejects.toMatchObject({ statusCode: 400 });
    expect(prismaMock.activity.findMany).not.toHaveBeenCalled();
    expect(prismaMock.activity.findFirst).not.toHaveBeenCalled();
  });

  it('escrita limpa tenant/leadId/type/status/owner/time; só-invisível não grava', async () => {
    prismaMock.lead.findFirst.mockResolvedValue({ id: 'lead-1' });
    prismaMock.activity.create.mockResolvedValue({
      id: 'act-1',
      type: 'Ligacao',
      status: 'Pendente',
    });
    prismaMock.timelineEvent.create.mockResolvedValue({});
    const repo = new PrismaActivityRepository();

    await repo.createWithTimeline('ｏｒｇ-１\u200b', {
      type: 'Ｌｉｇａçãｏ' as never,
      status: 'Ｐｅｎｄｅｎｔｅ\ufeff' as never,
      owner: 'Ｍａｒｉａ\u200b Ｓｉｌｖａ',
      time: '１４：３０',
      observations: '\u200b\ufeff',
      leadId: 'ｌｅａｄ\u200b-１',
      date: '2026-12-21',
    });
    expect(prismaMock.lead.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'lead-1', organizationId: 'org-1', deletedAt: null },
      }),
    );
    expect(prismaMock.activity.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        organizationId: 'org-1',
        leadId: 'lead-1',
        type: 'Ligacao',
        status: 'Pendente',
        owner: 'Maria Silva',
        time: '14:30',
        observations: null,
      }),
    });
    expect(prismaMock.timelineEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ leadId: 'lead-1' }),
    });

    vi.clearAllMocks();
    await expect(
      repo.createWithTimeline('org-1', {
        type: 'Tarefa',
        status: 'Pendente',
        owner: 'Maria',
        leadId: '\u200b\ufeff',
        date: '2026-12-21',
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      repo.createWithTimeline('org-1', {
        type: '\u200b' as never,
        status: 'Pendente',
        owner: 'Maria',
        leadId: 'lead-1',
        date: '2026-12-21',
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(prismaMock.activity.create).not.toHaveBeenCalled();
  });

  it('update/delete limpam tenant/id/leadId e campos máquina', async () => {
    prismaMock.activity.findFirst.mockResolvedValue({
      id: 'act-1',
      type: 'Tarefa',
      status: 'Pendente',
      leadId: 'lead-1',
    });
    prismaMock.lead.findFirst.mockResolvedValue({ id: 'lead-2' });
    prismaMock.activity.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.activity.findFirstOrThrow.mockResolvedValue({
      id: 'act-1',
      type: 'Tarefa',
      status: 'Concluida',
    });
    prismaMock.timelineEvent.create.mockResolvedValue({});
    const repo = new PrismaActivityRepository();

    await repo.updateWithTimeline('ｏｒｇ-１', 'ａｃｔ-１\u200b', {
      status: 'Ｃｏｎｃｌｕíｄａ' as never,
      leadId: 'ｌｅａｄ-２',
      owner: '\u200b\ufeff',
      time: '\u200b',
      observations: ' retorno\u200b ',
    });
    expect(prismaMock.activity.updateMany).toHaveBeenCalledWith({
      where: { id: 'act-1', organizationId: 'org-1', deletedAt: null },
      data: expect.objectContaining({
        status: 'Concluida',
        leadId: 'lead-2',
        owner: '',
        time: null,
        observations: 'retorno',
      }),
    });

    await repo.delete('ｏｒｇ-１\ufeff', 'ａｃｔ-１');
    expect(prismaMock.activity.updateMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: { id: 'act-1', organizationId: 'org-1', deletedAt: null },
      }),
    );
  });
});
