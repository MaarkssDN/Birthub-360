import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * FIX-LEADS-57: cópia de PDF/planilha/página traz fullwidth/zero-width —
 * organização/lead em variante fechavam/gravavam histórico fantasma (entrada
 * aberta anterior nunca fechava), etapa em variante persistia incasável,
 * mesmo dono nas duas grafias virava "mudança" falsa e data em variante
 * virava limpeza falsa. Só-invisível vale ausente: sem gravar fantasma.
 */
const prismaMock = {
  leadStageHistory: { updateMany: vi.fn(), create: vi.fn() },
  leadFieldChange: { createMany: vi.fn() },
};
vi.mock('../../../lib/prisma.js', () => ({ prisma: prismaMock }));
  $executeRaw: vi.fn().mockResolvedValue(1),
  lead: { findFirst: vi.fn().mockResolvedValue({ id: 'lead-1' }) },
  leadStageHistory: { findFirst: vi.fn().mockResolvedValue(null), updateMany: vi.fn(), create: vi.fn() },
vi.mock('../../../lib/prisma.js', () => ({
  prisma: prismaMock,
  runInTransaction: async (fn: (tx: typeof prismaMock) => Promise<unknown>) => fn(prismaMock),
}));

const { recordStageTransition } = await import('../leadStageHistory.service');
const { diffTrackedFields, recordLeadFieldChanges } = await import(
  '../leadFieldChangeHistory.service'
);

afterEach(() => {
  vi.clearAllMocks();
});

describe('histórico do lead com artefato de cópia', () => {
  it('organização/lead/etapa em variante fecham e gravam na forma limpa', async () => {
    prismaMock.leadStageHistory.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.leadStageHistory.create.mockResolvedValue({});
    const now = new Date('2026-12-21T00:00:00Z');

    await recordStageTransition(
      'ｏｒｇ-１\ufeff',
      'ｌｅａｄ-１\u200b',
      {
        id: 'ｓｔａｇｅ-２',
        name: 'Ｎｅｇｏｃｉａｃａｏ',
        probability: '５０' as unknown as number,
        isWon: 'ｔｒｕｅ' as unknown as boolean,
        isLost: false,
      },
      'ｐｉｐｅ-１',
      now,
    );

    expect(prismaMock.leadStageHistory.updateMany).toHaveBeenCalledWith({
      where: { organizationId: 'org-1', leadId: 'lead-1', exitedAt: null },
      data: { exitedAt: now },
    });
    expect(prismaMock.leadStageHistory.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        organizationId: 'org-1',
        leadId: 'lead-1',
        pipelineId: 'pipe-1',
        stageId: 'stage-2',
        stageName: 'Negociacao',
        probability: 50,
        isWon: true,
      }),
    });
  });

  it('identidade só-invisível não fecha nem grava fantasma', async () => {
    await recordStageTransition('\u200b\ufeff', 'lead-1', null, null);
    await recordLeadFieldChanges(
      'org-1',
      '\u200b',
      { owner: 'ana' },
      { owner: 'bia' },
      { source: 'crm' },
    );

    expect(prismaMock.leadStageHistory.updateMany).not.toHaveBeenCalled();
    expect(prismaMock.leadStageHistory.create).not.toHaveBeenCalled();
    expect(prismaMock.leadFieldChange.createMany).not.toHaveBeenCalled();
  });

  it('mesmo dono/data nas duas grafias não é mudança; só-invisível é ausência', () => {
    expect(
      diffTrackedFields(
        { owner: 'ａｎａ', expectedCloseAt: '２０２７-０１-１５' },
        { owner: 'ana\u200b', expectedCloseAt: '2027-01-15' },
      ),
    ).toEqual([]);
    expect(diffTrackedFields({ owner: 'ana' }, { owner: '\u200b\ufeff' })).toEqual([
      { field: 'owner', previousValue: 'ana', newValue: null },
    ]);
  });

  it('mudança real grava org/lead/ator/fonte/valores limpos', async () => {
    prismaMock.leadFieldChange.createMany.mockResolvedValue({ count: 1 });

    await recordLeadFieldChanges(
      'ｏｒｇ-１',
      'ｌｅａｄ-１',
      { owner: 'ana' },
      { owner: 'ｂｉａ' },
      {
        changedBy: 'ｕｓｅｒ-９',
        source: 'ｂａｔｃｈ' as never,
        now: new Date('2026-12-21T00:00:00Z'),
      },
    );

    expect(prismaMock.leadFieldChange.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          organizationId: 'org-1',
          leadId: 'lead-1',
          field: 'owner',
          previousValue: 'ana',
          newValue: 'bia',
          changedBy: 'user-9',
          source: 'batch',
        }),
      ],
    });
  });
});
