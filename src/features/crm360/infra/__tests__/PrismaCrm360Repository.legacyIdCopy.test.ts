import { CrmPipelineEntity, LeadFunnel, LeadStatus } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * FIX-PIPELINES-48 — id legado/importado de pipeline/etapa/lead gravado na
 * variante de cópia (fullwidth/zero-width): a entrada já é limpa
 * (FIX-PIPELINES-38/45/46) e nome/código/relação variantes já são
 * reconhecidos (FIX-PIPELINES-47), mas o lookup exato pelo id limpo não
 * achava o registro gravado na variante — board explícito 404 falso, mover
 * para a etapa variante estourava não-encontrado, lead variante não movia
 * nem convertia e lead com pipelineId variante sumia do board.
 */

const prismaMock = {
  crmPipelineStage: {
    findFirstOrThrow: vi.fn(),
    findFirst: vi.fn(),
    findMany: vi.fn(),
    createMany: vi.fn(),
  },
  crmPipeline: {
    findUnique: vi.fn(),
    findMany: vi.fn(),
    upsert: vi.fn(),
    update: vi.fn(),
    findFirst: vi.fn(),
    findFirstOrThrow: vi.fn(),
  },
  lead: {
    findFirstOrThrow: vi.fn(),
    findFirst: vi.fn(),
    findMany: vi.fn(),
    update: vi.fn(),
    count: vi.fn(),
    updateMany: vi.fn(),
    groupBy: vi.fn(),
  },
};

vi.mock('../../../../lib/prisma.js', () => ({ prisma: prismaMock }));

const recordStageTransitionMock = vi.fn();
vi.mock('../../../../shared/services/leadStageHistory.service.js', () => ({
  recordStageTransition: recordStageTransitionMock,
}));
vi.mock('../../../../shared/services/leadFieldChangeHistory.service.js', () => ({
  recordLeadFieldChanges: vi.fn(),
}));
vi.mock('../../../crm/application/dealClosureGate.js', () => ({
  ensureManualDealClosureAllowed: vi.fn(),
}));
vi.mock('../PrismaDealClosureGate.js', () => ({ prismaDealClosureGate: {} }));
vi.mock('../PrismaCrmDocumentRepository.js', () => ({
  PrismaCrmDocumentRepository: class {},
}));
vi.mock('../PrismaCrmDealItemsRepository.js', () => ({
  PrismaCrmDealItemsRepository: class {},
}));

const { PrismaCrm360Repository } = await import('../PrismaCrm360Repository.js');
const { LEAD_STAGES, DEAL_STAGES } = await import('../defaultPipelineStages.js');

const ORG = 'org-1';

/** Grafia fullwidth da mesma string ASCII (artefato de cópia/importação). */
function fw(value: string): string {
  return value.replace(/[!-~]/g, (char) => String.fromCodePoint(char.charCodeAt(0) + 0xfee0));
}

function defaultPipeline(isLead: boolean) {
  return {
    id: isLead ? 'pipe-lead' : 'pipe-deal',
    name: isLead ? 'Funil de Leads' : 'Funil de Negócios',
    active: true,
    deletedAt: null,
    isDefault: true,
    entity: isLead ? CrmPipelineEntity.Lead : CrmPipelineEntity.Negocio,
    sortOrder: isLead ? 0 : 1,
    organizationId: ORG,
    stages: (isLead ? LEAD_STAGES : DEAL_STAGES).map((stage, index) => ({
      id: `stage-${isLead ? 'lead' : 'deal'}-${index}`,
      code: stage.code,
      name: stage.name,
      leadStatus: stage.leadStatus,
      probability: stage.probability,
      isWon: false,
      isLost: false,
    })),
  };
}

function mockProvisioned() {
  prismaMock.crmPipeline.findUnique.mockImplementation(async ({ where }: any) =>
    defaultPipeline(where.organizationId_name.name === 'Funil de Leads'),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  prismaMock.lead.count.mockResolvedValue(0);
  prismaMock.lead.groupBy.mockResolvedValue([]);
  prismaMock.crmPipeline.findMany.mockResolvedValue([]);
});

describe('FIX-PIPELINES-48 — ids legados na variante de cópia', () => {
  it('board explícito acha pipeline com id variante e lead com pipelineId variante', async () => {
    mockProvisioned();
    const variantPipeline = {
      ...defaultPipeline(false),
      id: fw('pipe-custom'),
      name: 'Custom',
      isDefault: false,
    };
    prismaMock.crmPipeline.findFirst.mockResolvedValue(null);
    prismaMock.crmPipeline.findMany.mockResolvedValue([variantPipeline]);
    prismaMock.lead.groupBy.mockResolvedValue([
      { pipelineId: fw('pipe-custom') },
      { pipelineId: 'pipe-custom' },
      { pipelineId: 'pipe-outro' },
    ]);
    prismaMock.lead.findMany.mockResolvedValue([]);

    const board = await new PrismaCrm360Repository({} as never).getBoardLeads(
      ORG,
      'Negocio',
      'pipe-custom',
    );

    expect(board.stages.length).toBe(DEAL_STAGES.length);
    expect(prismaMock.lead.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          pipelineId: { in: [fw('pipe-custom'), 'pipe-custom'] },
        }),
      }),
    );
  });

  it('board explícito inexistente continua 404 sem varrer leads', async () => {
    mockProvisioned();
    prismaMock.crmPipeline.findFirst.mockResolvedValue(null);
    prismaMock.crmPipeline.findMany.mockResolvedValue([defaultPipeline(false)]);

    await expect(
      new PrismaCrm360Repository({} as never).getBoardLeads(ORG, 'Negocio', 'pipe-x'),
    ).rejects.toMatchObject({ statusCode: 404 });
    expect(prismaMock.lead.findMany).not.toHaveBeenCalled();
  });

  it('mover acha etapa e lead com id variante e grava no id real', async () => {
    const stage = {
      id: fw('stage-deal-2'),
      name: 'Proposta Enviada',
      code: 'proposta-enviada',
      probability: 45,
      leadStatus: LeadStatus.Proposta_Enviada,
      isWon: false,
      isLost: false,
      pipelineId: 'pipe-deal',
      pipeline: { id: 'pipe-deal', entity: CrmPipelineEntity.Negocio, organizationId: ORG },
    };
    prismaMock.crmPipelineStage.findFirstOrThrow.mockRejectedValue(
      Object.assign(new Error('not found'), { code: 'P2025' }),
    );
    prismaMock.crmPipelineStage.findFirst.mockResolvedValue(null);
    prismaMock.crmPipelineStage.findMany.mockResolvedValue([stage]);
    const previousLead = {
      id: fw('lead-1'),
      organizationId: ORG,
      funnel: LeadFunnel.Negocio,
      status: LeadStatus.Nova_Oportunidade,
      pipelineStageId: 'stage-deal-1',
      expectedCloseAt: null,
      closedAt: null,
    };
    prismaMock.lead.findFirstOrThrow.mockImplementation(async ({ where }: any) => {
      if (where.id === fw('lead-1')) return previousLead;
      throw Object.assign(new Error('not found'), { code: 'P2025' });
    });
    prismaMock.lead.findFirst.mockResolvedValue(null);
    prismaMock.lead.findMany.mockResolvedValue([{ id: fw('lead-1') }, { id: 'lead-2' }]);
    prismaMock.lead.update.mockImplementation(async ({ data }: any) => ({
      id: fw('lead-1'),
      organizationId: ORG,
      status: data.status,
      ...data,
    }));

    await new PrismaCrm360Repository({} as never).updateLeadStage(ORG, 'lead-1', 'stage-deal-2');

    expect(prismaMock.lead.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: fw('lead-1') }),
        data: expect.objectContaining({
          pipelineStage: { connect: { id: fw('stage-deal-2') } },
        }),
      }),
    );
    expect(recordStageTransitionMock).toHaveBeenCalledWith(
      ORG,
      fw('lead-1'),
      expect.objectContaining({ id: fw('stage-deal-2') }),
      'pipe-deal',
    );
  });

  it('converter acha lead com id variante e grava no id real', async () => {
    mockProvisioned();
    const previousLead = {
      id: `${fw('lead-1')}\u200b`,
      organizationId: ORG,
      funnel: LeadFunnel.Lead,
      status: LeadStatus.Qualificacao_SDR,
      closedAt: null,
      probability: null,
    };
    prismaMock.lead.findFirstOrThrow.mockImplementation(async ({ where }: any) => {
      if (where.id === previousLead.id) return previousLead;
      throw Object.assign(new Error('not found'), { code: 'P2025' });
    });
    prismaMock.lead.findFirst.mockResolvedValue(null);
    prismaMock.lead.findMany.mockResolvedValue([{ id: previousLead.id }]);
    prismaMock.lead.update.mockImplementation(async ({ data }: any) => ({
      id: previousLead.id,
      organizationId: ORG,
      status: data.status,
      ...data,
    }));

    await new PrismaCrm360Repository({} as never).convertLead(ORG, 'lead-1');

    expect(prismaMock.lead.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: previousLead.id }),
      }),
    );
    expect(recordStageTransitionMock).toHaveBeenCalledWith(
      ORG,
      previousLead.id,
      expect.anything(),
      'pipe-deal',
    );
  });
});
