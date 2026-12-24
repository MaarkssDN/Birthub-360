import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * FIX-LEADS-46: `extraFields` (owner/tags) de `updateLeadStatus` ia cru
 * quando chamado fora do lote (tool de IA, mesa de tratamento) — o lote
 * limpava antes (FIX-LEADS-36), o método público não: owner copiado
 * fullwidth/invisível ('ｕｓｅｒ-１', 'user\u200B-1') gravava dono
 * fantasma que não casa o vendedor, owner só-invisível (truthy) não
 * limpava o dono, e tags em variante duplicavam a forma limpa ou
 * viravam tag fantasma só-invisível na mesma escrita do status.
 */
vi.mock('../dealClosureGate.js', () => ({
  ensureManualDealClosureAllowed: vi.fn(),
}));
vi.mock('../../infra/PrismaDealClosureGate.js', () => ({
  prismaDealClosureGate: { marker: 'prisma-deal-closure-gate' },
}));
vi.mock('../../../../lib/eventsBus.js', () => ({ broadcastEvent: vi.fn() }));
vi.mock('../../../../lib/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

const { LeadUseCases } = await import('../LeadUseCases.js');

function makeUseCases() {
  const repository = {
    findById: vi.fn().mockResolvedValue({ id: 'lead-1', status: 'Lead Recebido' }),
    updateStatus: vi
      .fn()
      .mockResolvedValue({ id: 'lead-1', status: 'Qualificação (SDR)', bitrixLeadId: null }),
  };
  return { useCases: new LeadUseCases(repository as never), repository };
}

afterEach(() => {
  vi.clearAllMocks();
});

describe('LeadUseCases extraFields de cópia (FIX-LEADS-46)', () => {
  it('owner/tags fullwidth/invisível gravam na forma limpa, sem duplicata', async () => {
    const { useCases, repository } = makeUseCases();

    await useCases.updateLeadStatus('org-1', 'lead-1', 'Qualificação (SDR)', undefined, {
      owner: ' ｕｓｅｒ-１\uFEFF ',
      tags: ['ｖｉｐ', 'vip', ' quente\u200B ', '\u200B\uFEFF'],
    });

    expect(repository.updateStatus).toHaveBeenLastCalledWith(
      'org-1',
      'lead-1',
      'Qualificação (SDR)',
      { owner: 'user-1', tags: ['vip', 'quente'] },
    );
  });

  it('owner só-invisível limpa o dono; null e ausente preservados', async () => {
    const { useCases, repository } = makeUseCases();

    await useCases.updateLeadStatus('org-1', 'lead-1', 'Qualificação (SDR)', undefined, {
      owner: '\u200B\uFEFF',
    });
    expect(repository.updateStatus).toHaveBeenLastCalledWith(
      'org-1',
      'lead-1',
      'Qualificação (SDR)',
      { owner: null },
    );

    await useCases.updateLeadStatus('org-1', 'lead-1', 'Qualificação (SDR)', undefined, {
      owner: null,
      tags: [],
    });
    expect(repository.updateStatus).toHaveBeenLastCalledWith(
      'org-1',
      'lead-1',
      'Qualificação (SDR)',
      { owner: null, tags: [] },
    );
  });

  it('owner/tags de tipo errado são 400 sem gravar', async () => {
    const { useCases, repository } = makeUseCases();

    await expect(
      useCases.updateLeadStatus('org-1', 'lead-1', 'Qualificação (SDR)', undefined, {
        owner: 42 as never,
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      useCases.updateLeadStatus('org-1', 'lead-1', 'Qualificação (SDR)', undefined, {
        tags: ['vip', 42] as never,
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(repository.updateStatus).not.toHaveBeenCalled();
  });
});
