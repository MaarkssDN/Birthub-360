import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * FIX-LEADS-33: `findLeads` fora do controller (tool de IA em job-roles)
 * repassava status/page/limit crus ao repositório — status
 * identificador/inválido virava 500 de enum no Prisma, page/limit
 * NaN/negativo/fracionário quebrava skip/take e limit gigante era custo
 * irrestrito. O use case normaliza uma vez, com a mesma semântica da
 * borda HTTP (FIX-LEADS-22/queryLimit).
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
    findAllWithFilters: vi.fn().mockResolvedValue({ data: [], meta: { total: 0 } }),
  };
  return { useCases: new LeadUseCases(repository as never), repository };
}

afterEach(() => {
  vi.clearAllMocks();
});

describe('LeadUseCases.findLeads (FIX-LEADS-33)', () => {
  it('normaliza status identificador/com bordas, funnel e query antes de consultar', async () => {
    const { useCases, repository } = makeUseCases();

    await useCases.findLeads('org-1', ' Negocios_Ganhos ', 2, 25, ' Negocio ' as never, '  acme  ');

    expect(repository.findAllWithFilters).toHaveBeenCalledWith(
      'org-1',
      'Negócios Ganhos',
      2,
      25,
      'Negocio',
      'acme',
    );
  });

  // FIX-LEADS-37: termo de busca copiado fullwidth/invisível casa o
  // cadastro limpo; só-invisível é sem busca, não recorte vazio.
  it('query fullwidth/invisível normaliza e só-invisível vira sem busca', async () => {
    const { useCases, repository } = makeUseCases();
    await useCases.findLeads('org-1', undefined, 1, 50, undefined, ' Ａｃｍｅ\u200B ');
    expect(repository.findAllWithFilters).toHaveBeenLastCalledWith(
      'org-1',
      undefined,
      1,
      50,
      undefined,
      'Acme',
    );
    await useCases.findLeads('org-1', undefined, 1, 50, undefined, '\u200B\uFEFF');
    expect(repository.findAllWithFilters).toHaveBeenLastCalledWith(
      'org-1',
      undefined,
      1,
      50,
      undefined,
      undefined,
    );
  });

  it('status/query só-espaços viram sem filtro e paginação inválida cai nos padrões', async () => {
    const { useCases, repository } = makeUseCases();

    await useCases.findLeads('org-1', '   ', Number.NaN, -5, undefined, '   ');

    expect(repository.findAllWithFilters).toHaveBeenCalledWith(
      'org-1',
      undefined,
      1,
      50,
      undefined,
      undefined,
    );
  });

  it('clampa page/limit fracionários e gigantes nos tetos da borda HTTP', async () => {
    const { useCases, repository } = makeUseCases();

    await useCases.findLeads('org-1', undefined, 2.9, 999_999);

    expect(repository.findAllWithFilters).toHaveBeenCalledWith(
      'org-1',
      undefined,
      2,
      200,
      undefined,
      undefined,
    );
  });

  it('status/funnel inválidos são 400 sem consultar o repositório', async () => {
    const { useCases, repository } = makeUseCases();

    await expect(useCases.findLeads('org-1', 'Foo')).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      useCases.findLeads('org-1', undefined, 1, 50, 'Negócio' as never),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(repository.findAllWithFilters).not.toHaveBeenCalled();
  });
});
