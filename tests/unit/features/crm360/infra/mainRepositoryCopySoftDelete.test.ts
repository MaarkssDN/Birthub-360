import { CrmPipelineEntity, LeadStatus } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * FIX-CRM-RECEITA-43 — fronteira do repositório principal do CRM360.
 * Os sub-repositórios (documentos/itens) já casavam organizationId em
 * variante de cópia e filtravam soft-delete, mas `PrismaCrm360Repository`
 * seguia cru: org fullwidth/zero-width consultava tenant fantasma (e
 * provisionava pipelines nele), pipeline excluído seguia listável com
 * contagem de etapa incluindo leads excluídos, atividade de lead excluído
 * inflava KPI/foco do overview e empresa/contato excluídos vazavam
 * embutidos nos negócios.
 */

const prismaMock = {
  $transaction: vi.fn(async (ops: unknown[]) => Promise.all(ops as Promise<unknown>[])),
  crmPipeline: {
    findUnique: vi.fn(),
    upsert: vi.fn(),
    findFirst: vi.fn(),
    findFirstOrThrow: vi.fn(),
    findMany: vi.fn(async () => []),
  },
  crmPipelineStage: { createMany: vi.fn() },
  lead: {
    count: vi.fn(),
    findMany: vi.fn(),
    groupBy: vi.fn(),
    updateMany: vi.fn(),
  },
  activity: { count: vi.fn(), findMany: vi.fn() },
  crmCommercialDocument: { count: vi.fn() },
};

vi.mock('../../../../../src/lib/prisma.js', () => ({ prisma: prismaMock }));
vi.mock('../../../../../src/shared/services/leadStageHistory.service.js', () => ({
  recordStageTransition: vi.fn(),
}));
vi.mock('../../../../../src/shared/services/leadFieldChangeHistory.service.js', () => ({
  recordLeadFieldChanges: vi.fn(),
}));
vi.mock('../../../../../src/features/crm/application/dealClosureGate.js', () => ({
  ensureManualDealClosureAllowed: vi.fn(),
}));
vi.mock('../../../../../src/features/crm/infra/PrismaDealClosureGate.js', () => ({
  prismaDealClosureGate: {},
}));
vi.mock('../../../../../src/features/crm360/infra/PrismaCrmDocumentRepository.js', () => ({
  PrismaCrmDocumentRepository: class {},
}));
vi.mock('../../../../../src/features/crm360/infra/PrismaCrmDealItemsRepository.js', () => ({
  PrismaCrmDealItemsRepository: class {},
}));

const { PrismaCrm360Repository } = await import(
  '../../../../../src/features/crm360/infra/PrismaCrm360Repository.js'
);

const ORG = 'org-1';
// "org-1" em largura total + zero-width, como colado de PDF/planilha.
const ORG_VARIANT = 'ｏｒｇ-１\u200b';

function pipeline(entity: CrmPipelineEntity, sortOrder: number) {
  return {
    id: `pipe-${entity}`,
    name: entity === CrmPipelineEntity.Lead ? 'Funil de Leads' : 'Funil de Negócios',
    active: true,
    isDefault: true,
    entity,
    sortOrder,
    organizationId: ORG,
    deletedAt: null,
    stages: Array.from({ length: 20 }, (_, i) => ({ id: `st-${i}`, leadStatus: null })),
  };
}

function wheres(mock: ReturnType<typeof vi.fn>): Record<string, unknown>[] {
  return mock.mock.calls.map((call) => (call[0] as { where: Record<string, unknown> }).where);
}

beforeEach(() => {
  vi.clearAllMocks();
  prismaMock.$transaction.mockImplementation(async (ops: unknown[]) =>
    Promise.all(ops as Promise<unknown>[]),
  );
  prismaMock.crmPipeline.findUnique.mockImplementation(async ({ where }: never) => {
    const name = (where as { organizationId_name: { name: string } }).organizationId_name.name;
    return name === 'Funil de Leads'
      ? pipeline(CrmPipelineEntity.Lead, 0)
      : pipeline(CrmPipelineEntity.Negocio, 1);
  });
  prismaMock.crmPipeline.findMany.mockResolvedValue([]);
  prismaMock.lead.count.mockResolvedValue(0);
  prismaMock.lead.findMany.mockResolvedValue([]);
  prismaMock.lead.groupBy.mockResolvedValue([]);
  prismaMock.lead.updateMany.mockResolvedValue({ count: 0 });
  prismaMock.activity.count.mockResolvedValue(0);
  prismaMock.activity.findMany.mockResolvedValue([]);
  prismaMock.crmCommercialDocument.count.mockResolvedValue(0);
});

describe('FIX-CRM-RECEITA-43 — repositório principal: cópia + soft-delete', () => {
  it('overview com organizationId em variante consulta só a forma limpa', async () => {
    const repo = new PrismaCrm360Repository({} as never);
    await repo.getOverviewData(ORG_VARIANT);

    for (const call of prismaMock.crmPipeline.findUnique.mock.calls) {
      const where = (call[0] as { where: { organizationId_name: { organizationId: string } } })
        .where;
      expect(where.organizationId_name.organizationId).toBe(ORG);
    }
    const allWheres = [
      ...wheres(prismaMock.lead.count),
      ...wheres(prismaMock.lead.findMany),
      ...wheres(prismaMock.lead.groupBy),
      ...wheres(prismaMock.activity.count),
      ...wheres(prismaMock.activity.findMany),
      ...wheres(prismaMock.crmCommercialDocument.count),
    ];
    expect(allWheres.length).toBeGreaterThanOrEqual(10);
    for (const where of allWheres) expect(where.organizationId).toBe(ORG);
  });

  it('organizationId só-invisível falha explícito sem consultar o Prisma', async () => {
    const repo = new PrismaCrm360Repository({} as never);
    await expect(repo.getDeals('\u200b\ufeff')).rejects.toThrow(/organizationId/);
    await expect(repo.getPipelines('\u200b')).rejects.toThrow(/organizationId/);
    expect(prismaMock.lead.findMany).not.toHaveBeenCalled();
    expect(prismaMock.crmPipeline.findUnique).not.toHaveBeenCalled();
    expect(prismaMock.crmPipeline.findMany).not.toHaveBeenCalled();
  });

  it('getPipelines exclui pipeline soft-deleted e conta só leads vivos por etapa', async () => {
    const repo = new PrismaCrm360Repository({} as never);
    await repo.getPipelines(ORG_VARIANT);

    expect(prismaMock.crmPipeline.findMany).toHaveBeenCalledTimes(1);
    const arg = prismaMock.crmPipeline.findMany.mock.calls[0][0] as {
      where: Record<string, unknown>;
      include: {
        stages: { include: { _count: { select: { leads: unknown } } } };
      };
    };
    expect(arg.where).toMatchObject({ organizationId: ORG, deletedAt: null });
    expect(arg.include.stages.include._count.select.leads).toEqual({
      where: { deletedAt: null },
    });
  });

  it('overview: atividade de lead soft-deleted fora de KPI e foco', async () => {
    const repo = new PrismaCrm360Repository({} as never);
    await repo.getOverviewData(ORG);

    const activityWheres = [
      ...wheres(prismaMock.activity.count),
      ...wheres(prismaMock.activity.findMany),
    ];
    expect(activityWheres.length).toBe(3);
    for (const where of activityWheres) {
      expect(where.deletedAt).toBeNull();
      expect(where.lead).toEqual({ deletedAt: null });
    }
  });

  it('getDeals não vaza empresa/contato soft-deleted embutidos', async () => {
    prismaMock.lead.findMany.mockResolvedValue([
      {
        id: 'deal-1',
        status: LeadStatus.Nova_Oportunidade,
        company: { id: 'co-1', name: 'Excluída', deletedAt: new Date() },
        contact: { id: 'ct-1', name: 'Excluído', deletedAt: new Date() },
        pipelineStage: null,
      },
      {
        id: 'deal-2',
        status: LeadStatus.Nova_Oportunidade,
        company: { id: 'co-2', name: 'Viva', deletedAt: null },
        contact: null,
        pipelineStage: null,
      },
    ]);
    const repo = new PrismaCrm360Repository({} as never);
    const deals = (await repo.getDeals(ORG_VARIANT)) as Array<Record<string, unknown>>;

    expect(wheres(prismaMock.lead.findMany)[0].organizationId).toBe(ORG);
    expect(deals[0].company).toBeNull();
    expect(deals[0].contact).toBeNull();
    expect((deals[1].company as { id: string }).id).toBe('co-2');
  });
});
