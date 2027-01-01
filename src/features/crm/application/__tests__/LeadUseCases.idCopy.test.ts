import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * FIX-LEADS-39: o `id` do lead ia cru em findLeadById/updateLead/
 * updateLeadStatus/deleteLead/enrichLead — cópia de PDF/planilha/página
 * ou chamador interno/IA traz o id em largura total ou com zero-width
 * ('ｌｅａｄ-１', 'lead\u200B-1') e nunca casava o registro limpo
 * (404 falso); id só-invisível ia ao banco como se fosse valor.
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
    update: vi.fn().mockResolvedValue({ id: 'lead-1', status: 'Lead Recebido' }),
    updateStatus: vi.fn().mockResolvedValue({ id: 'lead-1', status: 'Qualificação (SDR)' }),
    delete: vi.fn().mockResolvedValue({ id: 'lead-1' }),
  };
  return { useCases: new LeadUseCases(repository as never), repository };
}

afterEach(() => {
  vi.clearAllMocks();
});

describe('LeadUseCases id de cópia (FIX-LEADS-39)', () => {
  it('find/delete com id fullwidth/invisível consultam a forma limpa', async () => {
    const { useCases, repository } = makeUseCases();

    await useCases.findLeadById('org-1', ' ｌｅａｄ-１ ');
    expect(repository.findById).toHaveBeenLastCalledWith('org-1', 'lead-1');

    await useCases.deleteLead('org-1', 'lead\u200B-1');
    expect(repository.delete).toHaveBeenLastCalledWith('org-1', 'lead-1');
  });

  it('updateLead/updateLeadStatus com id de cópia gravam na forma limpa', async () => {
    const { useCases, repository } = makeUseCases();

    await useCases.updateLead('org-1', 'ｌｅａｄ-１', { title: 'Acme' } as never);
    expect(repository.update).toHaveBeenLastCalledWith(
      'org-1',
      'lead-1',
      expect.objectContaining({ title: 'Acme' }),
    );

    await useCases.updateLeadStatus('org-1', 'lead\uFEFF-1', 'Qualificação (SDR)');
    expect(repository.updateStatus).toHaveBeenLastCalledWith(
      'org-1',
      'lead-1',
      'Qualificação (SDR)',
    );
  });

  it('id só-invisível é 400 sem consultar o repositório', async () => {
    const { useCases, repository } = makeUseCases();

    await expect(useCases.findLeadById('org-1', '\u200B\uFEFF')).rejects.toMatchObject({
      statusCode: 400,
    });
    await expect(useCases.deleteLead('org-1', ' \u200B ')).rejects.toMatchObject({
      statusCode: 400,
    });
    await expect(
      useCases.updateLeadStatus('org-1', '\u200B', 'Qualificação (SDR)'),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(repository.findById).not.toHaveBeenCalled();
    expect(repository.delete).not.toHaveBeenCalled();
    expect(repository.updateStatus).not.toHaveBeenCalled();
  });
});
