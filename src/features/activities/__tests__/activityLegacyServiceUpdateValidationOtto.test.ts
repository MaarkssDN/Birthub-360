import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * FIX-AGENDA-29: o update do serviço legado (tools de IA, fora da rota zod)
 * não validava nada — owner só-espaços gravava dono em branco, time "99:99"
 * derrubava o feed iCal e status/type fora do enum mapeavam para undefined,
 * virando sucesso sem efeito. Mesmo schema do PUT do ActivityUseCases.
 */
const txMock = {
  activity: { update: vi.fn() },
  timelineEvent: { create: vi.fn() },
};
const prismaMock = {
  activity: { findFirst: vi.fn(), findMany: vi.fn(), count: vi.fn() },
  lead: { findFirst: vi.fn() },
  $transaction: vi.fn(async (ops: unknown[]) => Promise.all(ops as Promise<unknown>[])),
};

vi.mock('../../../lib/prisma.js', () => ({
  prisma: prismaMock,
  runInTransaction: vi.fn(async (fn: (tx: typeof txMock) => unknown) => fn(txMock)),
}));
vi.mock('../../automations/automation.engine.js', () => ({
  automationEngine: { handle: vi.fn() },
}));

const { activityService } = await import('../services/activity.service.js');

afterEach(() => {
  vi.clearAllMocks();
});

describe('activityService.update — validação fora da rota (FIX-AGENDA-29)', () => {
  it('rejeita owner só-espaços, time inválido e status fora do enum sem gravar', async () => {
    prismaMock.activity.findFirst.mockResolvedValue({
      id: 'act-1',
      type: 'Ligacao',
      status: 'Pendente',
      owner: 'Ana',
      leadId: 'lead-1',
    });
    await expect(activityService.update('org-1', 'act-1', { owner: '   ' })).rejects.toThrow();
    await expect(activityService.update('org-1', 'act-1', { time: '99:99' })).rejects.toThrow();
    await expect(
      activityService.update('org-1', 'act-1', { status: 'Feita' as never }),
    ).rejects.toThrow();
    await expect(
      activityService.update('org-1', 'act-1', { recurrence: { frequency: 'daily', count: 3 } }),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(txMock.activity.update).not.toHaveBeenCalled();
  });

  it('apara owner com bordas e grava só o validado', async () => {
    prismaMock.activity.findFirst.mockResolvedValue({
      id: 'act-1',
      type: 'Ligacao',
      status: 'Pendente',
      owner: 'Ana',
      leadId: 'lead-1',
    });
    txMock.activity.update.mockResolvedValue({
      id: 'act-1',
      type: 'Ligacao',
      status: 'Pendente',
      owner: 'Bia',
      leadId: 'lead-1',
    });
    await activityService.update('org-1', 'act-1', { owner: '  Bia  ' });
    expect(txMock.activity.update).toHaveBeenCalledWith({
      where: { id: 'act-1', organizationId: 'org-1' },
      data: { owner: 'Bia' },
    });
  });
});
