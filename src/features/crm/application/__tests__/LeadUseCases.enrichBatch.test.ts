import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * FIX-LEADS-25: seleção explícita vazia ([]) caía no lote padrão e
 * enriquecia todas as empresas pendentes do tenant; ids com bordas não
 * casavam e só-espaços respondia sucesso com enqueued 0.
 */
const prismaMock = {
  lead: { findMany: vi.fn() },
  company: { updateMany: vi.fn() },
};
vi.mock('../../../../lib/prisma.js', () => ({ prisma: prismaMock }));
vi.mock('../../../../lib/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
const addBulk = vi.fn().mockResolvedValue(undefined);
vi.mock('../../../../lib/queue/enrichment.queue.js', () => ({
  enrichmentQueue: { addBulk: (...args: unknown[]) => addBulk(...args) },
}));
vi.mock('../../../../lib/queue/redis.js', () => ({ queuesEnabled: true }));
vi.mock('../dealClosureGate.js', () => ({ ensureManualDealClosureAllowed: vi.fn() }));
vi.mock('../../infra/PrismaDealClosureGate.js', () => ({ prismaDealClosureGate: {} }));
vi.mock('../../../../lib/eventsBus.js', () => ({ broadcastEvent: vi.fn() }));

const { LeadUseCases } = await import('../LeadUseCases.js');

function makeUseCases() {
  return new LeadUseCases({} as never);
}

afterEach(() => {
  vi.clearAllMocks();
});

describe('LeadUseCases.enqueueBatchEnrichment — seleção explícita (FIX-LEADS-25)', () => {
  it('lista vazia explícita é 400 e não enriquece o tenant inteiro', async () => {
    const useCases = makeUseCases();

    await expect(useCases.enqueueBatchEnrichment('org-1', [])).rejects.toThrow(
      'leadIds deve conter apenas ids',
    );
    expect(prismaMock.lead.findMany).not.toHaveBeenCalled();
    expect(addBulk).not.toHaveBeenCalled();
  });

  it('id só-espaços é 400 sem tocar o banco', async () => {
    const useCases = makeUseCases();

    await expect(useCases.enqueueBatchEnrichment('org-1', ['   '])).rejects.toThrow(
      'leadIds deve conter apenas ids',
    );
    expect(prismaMock.lead.findMany).not.toHaveBeenCalled();
  });

  it('ids com bordas aparam e deduplicam antes do findMany', async () => {
    prismaMock.lead.findMany.mockResolvedValue([
      { id: 'lead-1', companyId: 'comp-1', company: { cnpj: null, segment: null } },
    ]);
    prismaMock.company.updateMany.mockResolvedValue({ count: 1 });
    const useCases = makeUseCases();

    const result = await useCases.enqueueBatchEnrichment('org-1', [' lead-1 ', 'lead-1']);

    expect(prismaMock.lead.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: { in: ['lead-1'] }, organizationId: 'org-1' }),
      }),
    );
    expect(result).toEqual({ enqueued: 1, enfileirado: true });
    expect(addBulk).toHaveBeenCalledTimes(1);
  });

  it('ausente mantém o lote padrão de pendentes do tenant', async () => {
    prismaMock.lead.findMany.mockResolvedValue([]);
    const useCases = makeUseCases();

    const result = await useCases.enqueueBatchEnrichment('org-1');

    expect(prismaMock.lead.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          company: { enrichmentStatus: 'Pendente' },
          organizationId: 'org-1',
        }),
      }),
    );
    expect(result).toEqual({ enqueued: 0, enfileirado: true });
  });
});

describe('LeadUseCases.enqueueBatchEnrichment — cópia invisível/fullwidth (FIX-LEADS-36)', () => {
  it('ids fullwidth/invisível casam e deduplicam; só-invisível é 400', async () => {
    prismaMock.lead.findMany.mockResolvedValue([
      { id: 'lead-1', companyId: 'comp-1', company: { cnpj: null, segment: null } },
    ]);
    prismaMock.company.updateMany.mockResolvedValue({ count: 1 });
    const useCases = makeUseCases();

    const result = await useCases.enqueueBatchEnrichment('org-1', ['ｌｅａｄ-１', 'lead\u200B-1']);
    expect(prismaMock.lead.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: { in: ['lead-1'] }, organizationId: 'org-1' }),
      }),
    );
    expect(result).toEqual({ enqueued: 1, enfileirado: true });

    await expect(useCases.enqueueBatchEnrichment('org-1', ['\u200B\uFEFF'])).rejects.toThrow(
      'leadIds deve conter apenas ids',
    );
  });
});
