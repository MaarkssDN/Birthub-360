import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * FIX-AGENDA-18: a ordenação era só `date asc`. Como `date` guarda o dia
 * civil (meia-noite) e `time` o horário de parede separado, atividades do
 * mesmo dia ficavam em ordem indefinida do Postgres — agenda fora de hora
 * e paginação skip/take sem desempate estável (repete/pula entre páginas).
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

const { PrismaActivityRepository } = await import('../infra/PrismaActivityRepository.js');
const { activityService } = await import('../services/activity.service.js');

const EXPECTED_ORDER = [{ date: 'asc' }, { time: { sort: 'asc', nulls: 'last' } }, { id: 'asc' }];

afterEach(() => {
  vi.clearAllMocks();
});

describe('ordenação da agenda — dia, horário e desempate estável', () => {
  it('findRange ordena por date + time (null por último) + id', async () => {
    prismaMock.activity.findMany.mockResolvedValue([]);
    const repo = new PrismaActivityRepository();

    await repo.findRange(
      'org-1',
      new Date('2026-12-01T00:00:00Z'),
      new Date('2026-12-31T00:00:00Z'),
    );

    expect(prismaMock.activity.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ orderBy: EXPECTED_ORDER }),
    );
  });

  it('findAllPaginated usa a mesma ordem (paginação estável)', async () => {
    prismaMock.activity.findMany.mockResolvedValue([]);
    prismaMock.activity.count.mockResolvedValue(0);
    const repo = new PrismaActivityRepository();

    await repo.findAllPaginated('org-1', undefined, 2, 10);

    expect(prismaMock.activity.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ orderBy: EXPECTED_ORDER, skip: 10, take: 10 }),
    );
  });

  it('serviço legado (tools de IA) ordena igual no findAll e no findRange', async () => {
    prismaMock.activity.findMany.mockResolvedValue([]);
    prismaMock.activity.count.mockResolvedValue(0);

    await activityService.findAll('org-1');
    await activityService.findRange('org-1', '2026-12-01T00:00:00Z', '2026-12-31T00:00:00Z');

    expect(prismaMock.activity.findMany).toHaveBeenCalledTimes(2);
    for (const call of prismaMock.activity.findMany.mock.calls) {
      expect(call[0]).toEqual(expect.objectContaining({ orderBy: EXPECTED_ORDER }));
    }
  });
});
