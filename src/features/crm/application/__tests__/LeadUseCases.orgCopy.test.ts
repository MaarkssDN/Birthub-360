import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * FIX-LEADS-41: o `organizationId` ia cru em todos os métodos públicos
 * do LeadUseCases — cópia de PDF/planilha/página ou chamador interno/IA
 * traz o tenant em largura total ou com zero-width ('ｏｒｇ-１',
 * 'org\u200B-1') e nunca casava o tenant real (listagem vazia, 404
 * falso, escrita em tenant fantasma); tenant só-invisível ia ao banco
 * como se fosse valor.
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
    findAllWithFilters: vi.fn().mockResolvedValue([]),
    findById: vi.fn().mockResolvedValue({ id: 'lead-1', status: 'Lead Recebido' }),
    delete: vi.fn().mockResolvedValue({ id: 'lead-1' }),
    findAllForExport: vi.fn().mockResolvedValue([]),
  };
  return { useCases: new LeadUseCases(repository as never), repository };
}

afterEach(() => {
  vi.clearAllMocks();
});

describe('LeadUseCases organizationId de cópia (FIX-LEADS-41)', () => {
  it('findLeads/findLeadById/delete/export com tenant fullwidth/invisível consultam a forma limpa', async () => {
    const { useCases, repository } = makeUseCases();

    await useCases.findLeads(' ｏｒｇ-１ ');
    expect(repository.findAllWithFilters).toHaveBeenLastCalledWith(
      'org-1',
      undefined,
      1,
      50,
      undefined,
      undefined,
    );

    await useCases.findLeadById('org\u200B-1', 'lead-1');
    expect(repository.findById).toHaveBeenLastCalledWith('org-1', 'lead-1');

    await useCases.deleteLead('org\uFEFF-1', 'lead-1');
    expect(repository.delete).toHaveBeenLastCalledWith('org-1', 'lead-1');

    await useCases.exportLeadsCsv('ｏｒｇ-１');
    expect(repository.findAllForExport).toHaveBeenLastCalledWith('org-1');
  });

  it('tenant só-invisível é 400 sem consultar o repositório', async () => {
    const { useCases, repository } = makeUseCases();

    await expect(useCases.findLeads('\u200B\uFEFF')).rejects.toMatchObject({
      statusCode: 400,
    });
    await expect(useCases.findLeadById(' \u200B ', 'lead-1')).rejects.toMatchObject({
      statusCode: 400,
    });
    await expect(useCases.deleteLead('\u200B', 'lead-1')).rejects.toMatchObject({
      statusCode: 400,
    });
    await expect(useCases.exportLeadsCsv('\uFEFF')).rejects.toMatchObject({
      statusCode: 400,
    });
    expect(repository.findAllWithFilters).not.toHaveBeenCalled();
    expect(repository.findById).not.toHaveBeenCalled();
    expect(repository.delete).not.toHaveBeenCalled();
    expect(repository.findAllForExport).not.toHaveBeenCalled();
  });
});
