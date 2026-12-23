import { CrmPipelineEntity, LeadFunnel, LeadStatus } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * FIX-CRM-RECEITA-44 — board, transição de etapa e conversão do CRM360.
 * A frente 43 normalizou overview/pipelines/deals, mas getBoardLeads,
 * updateLeadStage e convertLead seguiam crus: org/lead/etapa/pipeline/funil
 * em variante de cópia consultavam tenant/entidade fantasma (board vazio,
 * transição/conversão "não encontrado"), só-invisível ia ao Prisma, pipeline
 * soft-deleted seguia servindo board/transição e empresa/contato excluídos
 * vazavam embutidos nas respostas.
 */

const prismaMock = {
  crmPipeline: {
    findUnique: vi.fn(),
    upsert: vi.fn(),
    findFirst: vi.fn(),
    findFirstOrThrow: vi.fn(),
    findMany: vi.fn(async () => []),
  },
  crmPipelineStage: { createMany: vi.fn(), findFirstOrThrow: vi.fn() },
  lead: {
    count: vi.fn(),
    findMany: vi.fn(),
    findFirstOrThrow: vi.fn(),
    groupBy: vi.fn(),
    update: vi.fn(),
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
    stages: Array.from({ length: 20 }, (_, i) => ({
      id: `st-${i}`,
      leadStatus: LeadStatus.Nova_Oportunidade,
      probability: 10,
    })),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  prismaMock.crmPipeline.findUnique.mockImplementation(async ({ where }: never) => {
    const name = (where as { organizationId_name: { name: string } }).organizationId_name.name;
    return name === 'Funil de Leads'
      ? pipeline(CrmPipelineEntity.Lead, 0)
      : pipeline(CrmPipelineEntity.Negocio, 1);
  });
  prismaMock.lead.count.mockResolvedValue(0);
  prismaMock.lead.findMany.mockResolvedValue([]);
  prismaMock.lead.updateMany.mockResolvedValue({ count: 0 });
});

describe('FIX-CRM-RECEITA-44 — board/transição/conversão: cópia + soft-delete', () => {
  it('board com org/funil/pipeline em variante consulta a forma limpa e não vaza excluídos', async () => {
    prismaMock.crmPipeline.findFirst.mockResolvedValue(pipeline(CrmPipelineEntity.Lead, 0));
    prismaMock.lead.findMany.mockResolvedValue([
      {
        id: 'lead-1',
        status: LeadStatus.Novo,
        company: { id: 'co-1', deletedAt: new Date() },
        contact: { id: 'ct-1', deletedAt: null },
        pipelineStage: null,
      },
    ]);
    const repo = new PrismaCrm360Repository({} as never);
    const board = await repo.getBoardLeads(ORG_VARIANT, 'Ｌｅａｄ\u200b', 'ｐｉｐｅ-Lead\u200b');

    const pipeWhere = (prismaMock.crmPipeline.findFirst.mock.calls[0][0] as { where: never })
      .where as Record<string, unknown>;
    expect(pipeWhere).toMatchObject({ id: 'pipe-Lead', organizationId: ORG, deletedAt: null });
    const leadWhere = (prismaMock.lead.findMany.mock.calls[0][0] as { where: never }).where as Record<
      string,
      unknown
    >;
    expect(leadWhere).toMatchObject({
      organizationId: ORG,
      funnel: LeadFunnel.Lead,
      deletedAt: null,
      pipelineId: 'pipe-Lead',
    });
    expect(board.leads[0].company).toBeNull();
    expect((board.leads[0].contact as { id: string }).id).toBe('ct-1');
  });

  it('board com org só-invisível falha explícito sem consultar', async () => {
    const repo = new PrismaCrm360Repository({} as never);
    await expect(repo.getBoardLeads('\u200b')).rejects.toThrow(/organizationId/);
    expect(prismaMock.crmPipeline.findUnique).not.toHaveBeenCalled();
    expect(prismaMock.lead.findMany).not.toHaveBeenCalled();
  });

  it('transição com ids em variante consulta/grava limpo, data em variante aceita, excluídos fora', async () => {
    prismaMock.crmPipelineStage.findFirstOrThrow.mockResolvedValue({
      id: 'st-1',
      name: 'Qualificação',
      pipelineId: 'pipe-Negocio',
      probability: 20,
      leadStatus: LeadStatus.Nova_Oportunidade,
      pipeline: { id: 'pipe-Negocio', entity: CrmPipelineEntity.Negocio, deletedAt: null },
    });
    prismaMock.lead.findFirstOrThrow.mockResolvedValue({
      id: 'lead-1',
      funnel: LeadFunnel.Negocio,
      pipelineStageId: 'st-0',
      closedAt: null,
      expectedCloseAt: null,
    });
    prismaMock.lead.update.mockResolvedValue({
      id: 'lead-1',
      status: LeadStatus.Nova_Oportunidade,
      company: { id: 'co-1', deletedAt: new Date() },
      contact: null,
      pipelineStage: null,
      dealItems: [],
    });
    const repo = new PrismaCrm360Repository({} as never);
    const updated = await repo.updateLeadStage(
      ORG_VARIANT,
      'ｌｅａｄ-１\u200b',
      'ｓｔ-１\u200b',
      '２０２７-０１-１５',
      'ｕｓｅｒ-１\u200b',
    );

    const stageWhere = (prismaMock.crmPipelineStage.findFirstOrThrow.mock.calls[0][0] as {
      where: never;
    }).where as Record<string, unknown>;
    expect(stageWhere).toMatchObject({
      id: 'st-1',
      pipeline: { organizationId: ORG, deletedAt: null },
    });
    const leadWhere = (prismaMock.lead.findFirstOrThrow.mock.calls[0][0] as { where: never })
      .where as Record<string, unknown>;
    expect(leadWhere).toMatchObject({ id: 'lead-1', organizationId: ORG, deletedAt: null });
    const updateArg = prismaMock.lead.update.mock.calls[0][0] as {
      where: Record<string, unknown>;
      data: { expectedCloseAt: Date };
    };
    expect(updateArg.where).toMatchObject({ id: 'lead-1', organizationId: ORG });
    expect(updateArg.data.expectedCloseAt.toISOString()).toBe('2027-01-15T00:00:00.000Z');
    expect(updated.company).toBeNull();
  });

  it('transição/conversão com id só-invisível falha explícito sem consultar', async () => {
    const repo = new PrismaCrm360Repository({} as never);
    await expect(repo.updateLeadStage(ORG, '\u200b', 'st-1')).rejects.toThrow(/leadId/);
    await expect(repo.updateLeadStage(ORG, 'lead-1', '\ufeff')).rejects.toThrow(/stageId/);
    await expect(repo.convertLead(ORG, '\u200b')).rejects.toThrow(/leadId/);
    expect(prismaMock.crmPipelineStage.findFirstOrThrow).not.toHaveBeenCalled();
    expect(prismaMock.lead.findFirstOrThrow).not.toHaveBeenCalled();
    expect(prismaMock.crmPipeline.findUnique).not.toHaveBeenCalled();
  });

  it('pipeline padrão soft-deleted revive no provisionamento, sem servir excluído', async () => {
    prismaMock.crmPipeline.findUnique.mockImplementation(async ({ where }: never) => {
      const name = (where as { organizationId_name: { name: string } }).organizationId_name.name;
      const base =
        name === 'Funil de Leads'
          ? pipeline(CrmPipelineEntity.Lead, 0)
          : pipeline(CrmPipelineEntity.Negocio, 1);
      return { ...base, deletedAt: new Date() };
    });
    prismaMock.crmPipeline.upsert.mockImplementation(async ({ create }: never) => ({
      ...(create as Record<string, unknown>),
      id: 'pipe-revivido',
      deletedAt: null,
      stages: Array.from({ length: 20 }, (_, i) => ({
        id: `st-${i}`,
        leadStatus: LeadStatus.Nova_Oportunidade,
        probability: 10,
      })),
    }));
    const repo = new PrismaCrm360Repository({} as never);
    await repo.getPipelines(ORG);

    expect(prismaMock.crmPipeline.upsert).toHaveBeenCalledTimes(2);
    for (const call of prismaMock.crmPipeline.upsert.mock.calls) {
      expect((call[0] as { update: Record<string, unknown> }).update).toMatchObject({
        deletedAt: null,
      });
    }
  });

  it('conversão com ids em variante grava limpo e não vaza excluídos', async () => {
    prismaMock.lead.findFirstOrThrow.mockResolvedValue({
      id: 'lead-1',
      funnel: LeadFunnel.Lead,
    });
    prismaMock.lead.update.mockResolvedValue({
      id: 'lead-1',
      status: LeadStatus.Nova_Oportunidade,
      company: null,
      contact: { id: 'ct-1', deletedAt: new Date() },
      pipeline: null,
      pipelineStage: null,
    });
    const repo = new PrismaCrm360Repository({} as never);
    const converted = await repo.convertLead(ORG_VARIANT, 'ｌｅａｄ-１\u200b');

    const leadWhere = (prismaMock.lead.findFirstOrThrow.mock.calls[0][0] as { where: never })
      .where as Record<string, unknown>;
    expect(leadWhere).toMatchObject({ id: 'lead-1', organizationId: ORG, deletedAt: null });
    const updateArg = prismaMock.lead.update.mock.calls[0][0] as {
      where: Record<string, unknown>;
    };
    expect(updateArg.where).toMatchObject({ id: 'lead-1', organizationId: ORG });
    expect(converted.contact).toBeNull();
  });
});
