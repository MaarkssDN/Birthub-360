import { beforeEach, describe, expect, it, vi } from 'vitest';

/** N55 — enriquecimento automático ao adicionar/corrigir CNPJ (58 Elisa). */
const mocks = vi.hoisted(() => ({
  queueCompanyEnrichment: vi.fn(),
  loggerError: vi.fn(),
}));

vi.mock('../../../../lib/queue/enrichment.queue.js', () => ({
  queueCompanyEnrichment: mocks.queueCompanyEnrichment,
}));
vi.mock('../../../../lib/logger.js', () => ({
  logger: { error: mocks.loggerError, info: vi.fn(), warn: vi.fn() },
}));
vi.mock('../../../prospecting/services/enrichment.service.js', () => ({
  enrichCompany: vi.fn(),
}));

const { CompanyUseCases } = await import('../CompanyUseCases.js');

// CNPJs sintéticos com dígitos verificadores válidos — nenhum dado real.
const CNPJ_A = '20540912000163';
const CNPJ_B = '11222333000181';

function makeUseCases(previous: Record<string, unknown> | null, updated: Record<string, unknown>) {
  const repository = {
    findAllWithFilters: vi.fn(),
    findById: vi.fn().mockResolvedValue(previous),
    create: vi.fn().mockResolvedValue(updated),
    update: vi.fn().mockResolvedValue(updated),
    delete: vi.fn(),
  };
  return { useCases: new CompanyUseCases(repository as never), repository };
}

const baseCompany = {
  id: 'company-1',
  legalName: 'Empresa Sintética LTDA',
  tradeName: 'Sintética',
  phones: [],
  emails: [],
  status: 'Ativo',
  tags: [],
  segment: 'Logística',
  createdAt: new Date(),
  updatedAt: new Date(),
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.queueCompanyEnrichment.mockResolvedValue({ enqueued: true });
});

describe('CompanyUseCases — N55 enriquecimento automático de CNPJ', () => {
  it('update adicionando CNPJ válido dispara enriquecimento com force e tenant', async () => {
    const { useCases } = makeUseCases(
      { ...baseCompany, cnpj: null },
      { ...baseCompany, cnpj: CNPJ_A },
    );

    const result = await useCases.updateCompany('org-1', 'company-1', { cnpj: CNPJ_A });

    expect(result.cnpj).toBe(CNPJ_A);
    expect(mocks.queueCompanyEnrichment).toHaveBeenCalledTimes(1);
    expect(mocks.queueCompanyEnrichment).toHaveBeenCalledWith(
      {
        companyId: 'company-1',
        organizationId: 'org-1',
        cnpj: CNPJ_A,
        segmentKeywords: ['Logística'],
      },
      { force: true },
    );
  });

  it('update corrigindo o CNPJ para outro válido redispara com o CNPJ novo', async () => {
    const { useCases } = makeUseCases(
      { ...baseCompany, cnpj: CNPJ_A },
      { ...baseCompany, cnpj: CNPJ_B },
    );

    await useCases.updateCompany('org-1', 'company-1', { cnpj: CNPJ_B });

    expect(mocks.queueCompanyEnrichment).toHaveBeenCalledWith(
      expect.objectContaining({ cnpj: CNPJ_B, organizationId: 'org-1' }),
      { force: true },
    );
  });

  it('update sem mexer no CNPJ não busca anterior nem dispara provider', async () => {
    const { useCases, repository } = makeUseCases(
      { ...baseCompany, cnpj: CNPJ_A },
      { ...baseCompany, cnpj: CNPJ_A, tradeName: 'Novo nome' },
    );

    await useCases.updateCompany('org-1', 'company-1', { tradeName: 'Novo nome' });

    expect(repository.findById).not.toHaveBeenCalled();
    expect(mocks.queueCompanyEnrichment).not.toHaveBeenCalled();
  });

  it('update com o mesmo CNPJ (só formatação) não redispara', async () => {
    const { useCases } = makeUseCases(
      { ...baseCompany, cnpj: CNPJ_A },
      { ...baseCompany, cnpj: CNPJ_A },
    );

    await useCases.updateCompany('org-1', 'company-1', { cnpj: '20.540.912/0001-63' });

    expect(mocks.queueCompanyEnrichment).not.toHaveBeenCalled();
  });

  it('falha ao agendar não mascara a empresa já atualizada (erro logado)', async () => {
    mocks.queueCompanyEnrichment.mockRejectedValue(new Error('fila indisponível'));
    const { useCases } = makeUseCases(
      { ...baseCompany, cnpj: null },
      { ...baseCompany, cnpj: CNPJ_A },
    );

    const result = await useCases.updateCompany('org-1', 'company-1', { cnpj: CNPJ_A });

    expect(result.cnpj).toBe(CNPJ_A);
    expect(mocks.loggerError).toHaveBeenCalledTimes(1);
  });

  it('create usa o helper canônico (fallback sem Redis), não a fila crua', async () => {
    const { useCases } = makeUseCases(null, { ...baseCompany, cnpj: CNPJ_A });

    await useCases.createCompany('org-1', {
      legalName: 'Empresa Sintética LTDA',
      tradeName: 'Sintética',
      cnpj: CNPJ_A,
    } as never);

    expect(mocks.queueCompanyEnrichment).toHaveBeenCalledTimes(1);
    expect(mocks.queueCompanyEnrichment).toHaveBeenCalledWith(
      expect.objectContaining({ companyId: 'company-1', organizationId: 'org-1', cnpj: CNPJ_A }),
      { force: undefined },
    );
  });
});
