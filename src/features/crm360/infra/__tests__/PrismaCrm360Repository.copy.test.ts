import { CrmPipelineEntity, LeadFunnel, LeadStatus } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * FIX-PIPELINES-46 — fronteira direta do `PrismaCrm360Repository` (overview/
 * pipelines/deals/board/mover/converter + `ensureDefaultPipelines`): chamador
 * interno/IA ou cópia de PDF/planilha/página traz tenant/funil/pipeline/lead/
 * etapa/data/ator em largura total ou com zero-width. O controller já limpa
 * (FIX-PIPELINES-38/39/45), mas o repositório consultava/gravava cru —
 * tenant fantasma (board/overview vazios em silêncio), 404 falso ao mover/
 * converter e ator só-invisível passando como identificado no gate de ganho.
 */

const prismaMock = {
  crmPipelineStage: { findFirstOrThrow: vi.fn(), createMany: vi.fn() },
  crmPipeline: {
    findUnique: vi.fn(),
    findMany: vi.fn(),
    upsert: vi.fn(),
    findFirst: vi.fn(),
    findFirstOrThrow: vi.fn(),
  },
  lead: {
    findFirstOrThrow: vi.fn(),
    findMany: vi.fn(),
    update: vi.fn(),
    count: vi.fn(),
    updateMany: vi.fn(),
    groupBy: vi.fn(),
  },
  activity: { count: vi.fn(), findMany: vi.fn() },
  crmCommercialDocument: { count: vi.fn() },
  $transaction: vi.fn(async (ops: unknown[]) => Promise.all(ops as Promise<unknown>[])),
};

vi.mock('../../../../lib/prisma.js', () => ({ prisma: prismaMock }));

const recordStageTransitionMock = vi.fn();
vi.mock('../../../../shared/services/leadStageHistory.service.js', () => ({
  recordStageTransition: recordStageTransitionMock,
}));

const recordLeadFieldChangesMock = vi.fn();
vi.mock('../../../../shared/services/leadFieldChangeHistory.service.js', () => ({
  recordLeadFieldChanges: recordLeadFieldChangesMock,
}));

const ensureManualDealClosureAllowedMock = vi.fn();
vi.mock('../../../crm/application/dealClosureGate.js', () => ({
  ensureManualDealClosureAllowed: ensureManualDealClosureAllowedMock,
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
const LEAD_ID = 'lead-1';

function makeRepo() {
  return new PrismaCrm360Repository({} as never);
}

function mockProvisioned() {
  prismaMock.crmPipeline.findUnique.mockImplementation(async ({ where }: any) => {
    const name = where.organizationId_name.name;
    const isLead = name === 'Funil de Leads';
    return {
      id: isLead ? 'pipe-lead' : 'pipe-deal',
      name,
      active: true,
      deletedAt: null,
      isDefault: true,
      entity: isLead ? CrmPipelineEntity.Lead : CrmPipelineEntity.Negocio,
      sortOrder: isLead ? 0 : 1,
      organizationId: ORG,
      stages: (isLead ? LEAD_STAGES : DEAL_STAGES).map((s, i) => ({
        id: `stage-${i}`,
        code: s.code,
        leadStatus: s.leadStatus,
      })),
    };
  });
  prismaMock.lead.count.mockResolvedValue(0);
}

beforeEach(() => {
  vi.clearAllMocks();
  // FIX-PIPELINES-47: sem match exato, o provisionamento procura a variante.
  prismaMock.crmPipeline.findMany.mockResolvedValue([]);
});

describe('FIX-PIPELINES-46 — fronteira do repositório CRM360', () => {
  it('board/deals/pipelines com tenant/funil/pipeline copiados consultam a forma limpa', async () => {
    mockProvisioned();
    prismaMock.crmPipeline.findFirst.mockResolvedValue({
      id: 'pipe-deal',
      entity: CrmPipelineEntity.Negocio,
      organizationId: ORG,
      stages: [
        { id: 'stage-deal-1', name: 'Nova Oportunidade', leadStatus: LeadStatus.Nova_Oportunidade },
      ],
    });
    prismaMock.lead.findMany.mockResolvedValue([]);
    prismaMock.crmPipeline.findMany.mockResolvedValue([]);

    await makeRepo().getBoardLeads('ｏｒｇ-１\ufeff', 'Ｎｅｇｏｃｉｏ\u200b', 'ｐｉｐｅ-ｄｅａｌ');
    await makeRepo().getDeals('ｏｒｇ-１\u200b');
    await makeRepo().getPipelines('ｏｒｇ-１\ufeff');

    expect(prismaMock.crmPipeline.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { organizationId_name: { organizationId: ORG, name: 'Funil de Leads' } },
      }),
    );
    expect(prismaMock.crmPipeline.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'pipe-deal', organizationId: ORG, active: true, deletedAt: null },
      }),
    );
    expect(prismaMock.lead.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          organizationId: ORG,
          funnel: LeadFunnel.Negocio,
          deletedAt: null,
          pipelineId: 'pipe-deal',
        },
      }),
    );
    expect(prismaMock.crmPipeline.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { organizationId: ORG, deletedAt: null } }),
    );
  });

  it('mover com tenant/lead/etapa/data/ator copiados consulta, grava e historica na forma limpa', async () => {
    const stage = {
      id: 'stage-deal-2',
      name: 'Proposta Enviada',
      code: 'proposta-enviada',
      probability: 45,
      leadStatus: LeadStatus.Proposta_Enviada,
      isWon: false,
      isLost: false,
      pipelineId: 'pipe-deal',
      pipeline: { id: 'pipe-deal', entity: CrmPipelineEntity.Negocio, organizationId: ORG },
    };
    prismaMock.crmPipelineStage.findFirstOrThrow.mockResolvedValue(stage);
    prismaMock.lead.findFirstOrThrow.mockResolvedValue({
      id: LEAD_ID,
      organizationId: ORG,
      funnel: LeadFunnel.Negocio,
      status: LeadStatus.Nova_Oportunidade,
      pipelineId: 'pipe-deal',
      pipelineStageId: 'stage-deal-1',
      probability: 15,
      closedAt: null,
      expectedCloseAt: null,
      deletedAt: null,
    });
    prismaMock.lead.update.mockResolvedValue({
      id: LEAD_ID,
      organizationId: ORG,
      status: LeadStatus.Proposta_Enviada,
      company: null,
      contact: null,
      pipelineStage: null,
      dealItems: [],
    });

    await makeRepo().updateLeadStage(
      'ｏｒｇ-１\ufeff',
      'ｌｅａｄ-１\u200b',
      'ｓｔａｇｅ-ｄｅａｌ-２',
      '２０２６-１２-３１T００:００:００.０００Z',
      'ｕｓｅｒ-１\u200b',
    );

    expect(prismaMock.crmPipelineStage.findFirstOrThrow).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: 'stage-deal-2',
          pipeline: { organizationId: ORG, active: true, deletedAt: null },
        },
      }),
    );
    expect(prismaMock.lead.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: LEAD_ID,
          organizationId: ORG,
          deletedAt: null,
          pipelineStageId: 'stage-deal-1',
        },
        data: expect.objectContaining({
          expectedCloseAt: new Date('2026-12-31T00:00:00.000Z'),
        }),
      }),
    );
    expect(recordStageTransitionMock).toHaveBeenCalledWith(ORG, LEAD_ID, stage, 'pipe-deal');
    expect(recordLeadFieldChangesMock).toHaveBeenCalledWith(
      ORG,
      LEAD_ID,
      { expectedCloseAt: null },
      { expectedCloseAt: new Date('2026-12-31T00:00:00.000Z') },
      { source: 'crm360', changedBy: 'user-1' },
    );
  });

  it('converter com tenant/lead copiados provisiona e grava na forma limpa', async () => {
    prismaMock.crmPipeline.findUnique.mockResolvedValue(null);
    prismaMock.crmPipeline.upsert.mockImplementation(({ create }: { create: any }) => {
      const stages = (create.stages?.create ?? []).map((s: any, i: number) => ({
        ...s,
        id: `stage-${create.name === 'Funil de Leads' ? 'lead' : 'deal'}-${i}`,
        pipelineId: 'pipe-x',
      }));
      return Promise.resolve({ ...create, id: `pipe-${create.name}`, stages });
    });
    prismaMock.lead.count.mockResolvedValue(0);
    prismaMock.lead.findFirstOrThrow.mockResolvedValue({
      id: LEAD_ID,
      organizationId: ORG,
      funnel: LeadFunnel.Lead,
      status: LeadStatus.Reuniao_Agendada,
      pipelineId: 'pipe-lead',
      pipelineStageId: 'stage-lead-0',
      probability: null,
      closedAt: null,
      deletedAt: null,
    });
    prismaMock.lead.update.mockResolvedValue({
      id: LEAD_ID,
      organizationId: ORG,
      status: LeadStatus.Nova_Oportunidade,
      company: null,
      contact: null,
      pipeline: null,
      pipelineStage: null,
    });

    await makeRepo().convertLead('ｏｒｇ-１\ufeff', 'ｌｅａｄ-１\u200b');

    expect(prismaMock.crmPipeline.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { organizationId_name: { organizationId: ORG, name: 'Funil de Leads' } },
        create: expect.objectContaining({ organizationId: ORG }),
      }),
    );
    expect(prismaMock.lead.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: LEAD_ID, organizationId: ORG, deletedAt: null, funnel: LeadFunnel.Lead },
      }),
    );
    expect(recordStageTransitionMock).toHaveBeenCalledWith(
      ORG,
      LEAD_ID,
      expect.objectContaining({ code: DEAL_STAGES[0].code }),
      'pipe-Funil de Negócios',
    );
  });

  it('só-invisível é 400 sem consultar; ator só-invisível não passa no gate de ganho', async () => {
    await expect(makeRepo().getDeals('\u200b\ufeff')).rejects.toMatchObject({ statusCode: 400 });
    await expect(makeRepo().updateLeadStage(ORG, '\u200b', 'stage-deal-2')).rejects.toMatchObject({
      statusCode: 400,
    });
    await expect(makeRepo().convertLead('\u200b\ufeff', LEAD_ID)).rejects.toMatchObject({
      statusCode: 400,
    });
    expect(prismaMock.lead.findMany).not.toHaveBeenCalled();
    expect(prismaMock.crmPipelineStage.findFirstOrThrow).not.toHaveBeenCalled();
    expect(prismaMock.crmPipeline.findUnique).not.toHaveBeenCalled();

    prismaMock.crmPipelineStage.findFirstOrThrow.mockResolvedValue({
      id: 'stage-deal-9',
      name: 'Negócios Ganhos',
      code: 'ganhos',
      probability: 100,
      leadStatus: LeadStatus.Negocios_Ganhos,
      isWon: true,
      isLost: false,
      pipelineId: 'pipe-deal',
      pipeline: { id: 'pipe-deal', entity: CrmPipelineEntity.Negocio, organizationId: ORG },
    });
    prismaMock.lead.findFirstOrThrow.mockResolvedValue({
      id: LEAD_ID,
      organizationId: ORG,
      funnel: LeadFunnel.Negocio,
      status: LeadStatus.Proposta_Enviada,
      pipelineId: 'pipe-deal',
      pipelineStageId: 'stage-deal-2',
      probability: 45,
      closedAt: null,
      expectedCloseAt: null,
      deletedAt: null,
    });

    await expect(
      makeRepo().updateLeadStage(ORG, LEAD_ID, 'stage-deal-9', undefined, '\u200b\ufeff'),
    ).rejects.toMatchObject({ statusCode: 401 });
    expect(ensureManualDealClosureAllowedMock).not.toHaveBeenCalled();
    expect(prismaMock.lead.update).not.toHaveBeenCalled();
  });
});
