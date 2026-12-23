import { CrmPipelineEntity, LeadFunnel, LeadStatus } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError } from '../../../../shared/middlewares/errorHandler.js';

/**
 * POS3-42-STAGE-TRANSITIONS — cobre as correções de consistência de `updateLeadStage` e
 * `convertLead` em `PrismaCrm360Repository`:
 *  - transição cross-funnel rejeitada (etapa de pipeline Lead em registro Negócio e vice-versa);
 *  - etapa sem `leadStatus` rejeitada (deixaria status/closedAt divergentes da etapa);
 *  - `expectedCloseDate` inválida → 400 (antes virava Invalid Date e estourava 500 no Prisma);
 *  - lead soft-deleted não pode mudar de etapa;
 *  - `convertLead` é mão única Lead → Negócio (registro já em Negócio → 409, sem reset espúrio).
 */

const prismaMock = {
  crmPipelineStage: {
    findFirstOrThrow: vi.fn(),
    createMany: vi.fn(),
  },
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

// Os repositórios delegados (documentos/itens) não participam das transições — stubs para não
// carregar Stripe/Prisma de documentos neste teste.
vi.mock('../PrismaCrmDocumentRepository.js', () => ({
  PrismaCrmDocumentRepository: class {},
}));
vi.mock('../PrismaCrmDealItemsRepository.js', () => ({
  PrismaCrmDealItemsRepository: class {},
}));

const { PrismaCrm360Repository, ensureDefaultPipelines } = await import(
  '../PrismaCrm360Repository.js'
);
const { LEAD_STAGES, DEAL_STAGES } = await import('../defaultPipelineStages.js');

const ORG = 'org-1';
const LEAD_ID = 'lead-1';

function makeStage(overrides: Record<string, unknown> = {}) {
  return {
    id: 'stage-deal-2',
    name: 'Proposta Enviada',
    code: 'proposta-enviada',
    color: '#8b5cf6',
    sortOrder: 1,
    probability: 45,
    leadStatus: LeadStatus.Proposta_Enviada,
    isWon: false,
    isLost: false,
    pipelineId: 'pipe-deal',
    pipeline: { id: 'pipe-deal', entity: CrmPipelineEntity.Negocio, organizationId: ORG },
    ...overrides,
  };
}

function makeLeadStage(overrides: Record<string, unknown> = {}) {
  return makeStage({
    id: 'stage-lead-3',
    name: 'Reunião Agendada',
    code: 'reuniao-agendada',
    leadStatus: LeadStatus.Reuniao_Agendada,
    pipelineId: 'pipe-lead',
    pipeline: { id: 'pipe-lead', entity: CrmPipelineEntity.Lead, organizationId: ORG },
    ...overrides,
  });
}

function makePreviousLead(overrides: Record<string, unknown> = {}) {
  return {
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
    ...overrides,
  };
}

function makeUpdatedLead(overrides: Record<string, unknown> = {}) {
  return {
    id: LEAD_ID,
    organizationId: ORG,
    funnel: LeadFunnel.Negocio,
    status: LeadStatus.Proposta_Enviada,
    pipelineId: 'pipe-deal',
    pipelineStageId: 'stage-deal-2',
    probability: 45,
    closedAt: null,
    expectedCloseAt: null,
    company: null,
    contact: null,
    pipelineStage: null,
    dealItems: [],
    ...overrides,
  };
}

function makeRepo() {
  return new PrismaCrm360Repository({} as never);
}

beforeEach(() => {
  vi.clearAllMocks();
  // FIX-PIPELINES-47: sem match exato, o provisionamento procura a variante.
  prismaMock.crmPipeline.findMany.mockResolvedValue([]);
});

describe('PrismaCrm360Repository.updateLeadStage — transições válidas', () => {
  it('move um Negócio dentro do pipeline de Negócios: status, probabilidade, etapa e histórico', async () => {
    const stage = makeStage();
    prismaMock.crmPipelineStage.findFirstOrThrow.mockResolvedValue(stage);
    prismaMock.lead.findFirstOrThrow.mockResolvedValue(makePreviousLead());
    prismaMock.lead.update.mockResolvedValue(makeUpdatedLead());

    const result = await makeRepo().updateLeadStage(ORG, LEAD_ID, stage.id, undefined, 'user-1');

    expect(prismaMock.lead.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: LEAD_ID,
          organizationId: ORG,
          deletedAt: null,
          pipelineStageId: 'stage-deal-1',
        },
        data: expect.objectContaining({
          probability: 45,
          status: LeadStatus.Proposta_Enviada,
          funnel: LeadFunnel.Negocio,
          pipeline: { connect: { id: 'pipe-deal' } },
          pipelineStage: { connect: { id: 'stage-deal-2' } },
        }),
      }),
    );
    expect(recordStageTransitionMock).toHaveBeenCalledWith(ORG, LEAD_ID, stage, 'pipe-deal');
    expect(result).toMatchObject({ status: 'Proposta Enviada' });
  });

  it('reabre um negócio fechado: sai de status fechado para etapa aberta e limpa closedAt', async () => {
    const stage = makeStage();
    prismaMock.crmPipelineStage.findFirstOrThrow.mockResolvedValue(stage);
    prismaMock.lead.findFirstOrThrow.mockResolvedValue(
      makePreviousLead({
        status: LeadStatus.Negocios_Perdidos,
        closedAt: new Date('2026-01-01'),
      }),
    );
    prismaMock.lead.update.mockResolvedValue(makeUpdatedLead());

    await makeRepo().updateLeadStage(ORG, LEAD_ID, stage.id);

    expect(prismaMock.lead.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ closedAt: null }),
      }),
    );
  });

  it('aceita expectedCloseDate válida e registra a mudança em LeadFieldChange', async () => {
    const stage = makeStage();
    const closeDate = new Date('2026-12-31T00:00:00.000Z');
    prismaMock.crmPipelineStage.findFirstOrThrow.mockResolvedValue(stage);
    prismaMock.lead.findFirstOrThrow.mockResolvedValue(makePreviousLead());
    prismaMock.lead.update.mockResolvedValue(makeUpdatedLead({ expectedCloseAt: closeDate }));

    await makeRepo().updateLeadStage(ORG, LEAD_ID, stage.id, closeDate, 'user-1');

    expect(prismaMock.lead.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ expectedCloseAt: closeDate }),
      }),
    );
    expect(recordLeadFieldChangesMock).toHaveBeenCalledWith(
      ORG,
      LEAD_ID,
      { expectedCloseAt: null },
      { expectedCloseAt: closeDate },
      { source: 'crm360', changedBy: 'user-1' },
    );
  });
});

describe('PrismaCrm360Repository.updateLeadStage — transições inválidas', () => {
  it('rejeita mover um Negócio para etapa do pipeline de Leads (cross-funnel)', async () => {
    const stage = makeLeadStage();
    prismaMock.crmPipelineStage.findFirstOrThrow.mockResolvedValue(stage);
    prismaMock.lead.findFirstOrThrow.mockResolvedValue(makePreviousLead());

    await expect(makeRepo().updateLeadStage(ORG, LEAD_ID, stage.id)).rejects.toMatchObject({
      statusCode: 400,
    });
    expect(prismaMock.lead.update).not.toHaveBeenCalled();
    expect(recordStageTransitionMock).not.toHaveBeenCalled();
  });

  it('rejeita mover um Lead para etapa do pipeline de Negócios (contornaria convertLead)', async () => {
    const stage = makeStage();
    prismaMock.crmPipelineStage.findFirstOrThrow.mockResolvedValue(stage);
    prismaMock.lead.findFirstOrThrow.mockResolvedValue(
      makePreviousLead({ funnel: LeadFunnel.Lead, status: LeadStatus.Reuniao_Agendada }),
    );

    await expect(makeRepo().updateLeadStage(ORG, LEAD_ID, stage.id)).rejects.toMatchObject({
      statusCode: 400,
    });
    expect(prismaMock.lead.update).not.toHaveBeenCalled();
  });

  it('rejeita etapa sem leadStatus mapeado (deixaria status divergente da etapa)', async () => {
    const stage = makeStage({ leadStatus: null });
    prismaMock.crmPipelineStage.findFirstOrThrow.mockResolvedValue(stage);
    prismaMock.lead.findFirstOrThrow.mockResolvedValue(makePreviousLead());

    await expect(makeRepo().updateLeadStage(ORG, LEAD_ID, stage.id)).rejects.toMatchObject({
      statusCode: 400,
    });
    expect(prismaMock.lead.update).not.toHaveBeenCalled();
  });

  it('rejeita expectedCloseDate inválida com 400 (antes virava Invalid Date → 500 no Prisma)', async () => {
    const stage = makeStage();
    prismaMock.crmPipelineStage.findFirstOrThrow.mockResolvedValue(stage);
    prismaMock.lead.findFirstOrThrow.mockResolvedValue(makePreviousLead());

    await expect(
      makeRepo().updateLeadStage(ORG, LEAD_ID, stage.id, new Date('data-invalida')),
    ).rejects.toBeInstanceOf(AppError);
    await expect(
      makeRepo().updateLeadStage(ORG, LEAD_ID, stage.id, 'não-é-data'),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(prismaMock.lead.update).not.toHaveBeenCalled();
  });

  it('não move registro inexistente/de outro tenant/deleted: propaga o erro do findFirst', async () => {
    prismaMock.crmPipelineStage.findFirstOrThrow.mockResolvedValue(makeStage());
    prismaMock.lead.findFirstOrThrow.mockRejectedValue(new Error('not found'));

    await expect(makeRepo().updateLeadStage(ORG, 'outro', 'stage-x')).rejects.toThrow('not found');
    expect(prismaMock.lead.update).not.toHaveBeenCalled();
  });
});

describe('PrismaCrm360Repository.convertLead — conversão mão única', () => {
  function mockDefaultPipelines() {
    // ensureDefaultPipelines → upsertDefaultPipeline: findUnique null força o caminho upsert;
    // devolvemos pipelines já com todos os estágios para pular createMany/findFirstOrThrow.
    prismaMock.crmPipeline.findUnique.mockResolvedValue(null);
    prismaMock.crmPipeline.upsert.mockImplementation(({ create }: { create: any }) => {
      const stages = (create.stages?.create ?? []).map((s: any, i: number) => ({
        ...s,
        id: `stage-${create.name === 'Funil de Leads' ? 'lead' : 'deal'}-${i}`,
        pipelineId: 'pipe-x',
      }));
      return Promise.resolve({ ...create, id: `pipe-${create.name}`, stages });
    });
    prismaMock.lead.count.mockResolvedValue(0); // attachLegacyRecords: nenhum órfão
  }

  it('converte Lead → Negócio: funil, 1ª etapa, timeline e histórico', async () => {
    mockDefaultPipelines();
    prismaMock.lead.findFirstOrThrow.mockResolvedValue(
      makePreviousLead({ funnel: LeadFunnel.Lead, status: LeadStatus.Reuniao_Agendada }),
    );
    prismaMock.lead.update.mockResolvedValue(
      makeUpdatedLead({ funnel: LeadFunnel.Negocio, pipelineStageId: 'stage-deal-0' }),
    );

    await makeRepo().convertLead(ORG, LEAD_ID);

    expect(prismaMock.lead.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: LEAD_ID, organizationId: ORG, deletedAt: null, funnel: LeadFunnel.Lead },
        data: expect.objectContaining({
          funnel: LeadFunnel.Negocio,
          status: LeadStatus.Nova_Oportunidade,
          pipelineStageId: 'stage-deal-0',
          closedAt: null,
          timeline: { create: { type: 'conversion', description: 'Lead convertido em negócio' } },
        }),
      }),
    );
    expect(recordStageTransitionMock).toHaveBeenCalledTimes(1);
  });

  it('rejeita converter registro que já é Negócio (409) — sem reset de etapa/closedAt', async () => {
    mockDefaultPipelines();
    prismaMock.lead.findFirstOrThrow.mockResolvedValue(makePreviousLead()); // funnel Negocio

    await expect(makeRepo().convertLead(ORG, LEAD_ID)).rejects.toMatchObject({
      statusCode: 409,
    });
    expect(prismaMock.lead.update).not.toHaveBeenCalled();
    expect(recordStageTransitionMock).not.toHaveBeenCalled();
  });
});

describe('PrismaCrm360Repository.getBoardLeads — kanban sem falso sucesso', () => {
  function mockDefaultPipelines() {
    prismaMock.crmPipeline.findUnique.mockImplementation(async ({ where }: any) => {
      const name = where.organizationId_name.name;
      const isLead = name === 'Funil de Leads';
      return {
        id: isLead ? 'pipe-lead' : 'pipe-deal',
        name,
        active: true,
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

  it('rejeita funil inválido em vez de cair em Negocio silenciosamente', async () => {
    await expect(makeRepo().getBoardLeads(ORG, 'FunilInexistente')).rejects.toMatchObject({
      statusCode: 400,
    });
    expect(prismaMock.lead.findMany).not.toHaveBeenCalled();
  });

  it('pipelineId explícito inexistente/cross-tenant → 404, sem fallback para o default', async () => {
    mockDefaultPipelines();
    prismaMock.crmPipeline.findFirst.mockResolvedValue(null);
    await expect(
      makeRepo().getBoardLeads(ORG, 'Negocio', 'pipe-de-outra-org'),
    ).rejects.toMatchObject({ statusCode: 404 });
    // findFirst só foi chamado para o pipeline pedido — nenhum fallback default depois.
    expect(prismaMock.crmPipeline.findFirst).toHaveBeenCalledTimes(1);
    expect(prismaMock.lead.findMany).not.toHaveBeenCalled();
  });

  it('pipelineId de outro funil → 400 (board não mistura etapas de Lead com deals)', async () => {
    mockDefaultPipelines();
    prismaMock.crmPipeline.findFirst.mockResolvedValue({
      id: 'pipe-lead',
      entity: CrmPipelineEntity.Lead,
      organizationId: ORG,
      stages: [],
    });
    await expect(makeRepo().getBoardLeads(ORG, 'Negocio', 'pipe-lead')).rejects.toMatchObject({
      statusCode: 400,
    });
    expect(prismaMock.lead.findMany).not.toHaveBeenCalled();
  });

  it('board válido filtra soft-deleted e escopa organizationId/funnel/pipeline', async () => {
    mockDefaultPipelines();
    prismaMock.crmPipeline.findFirst.mockResolvedValue({
      id: 'pipe-deal',
      entity: CrmPipelineEntity.Negocio,
      organizationId: ORG,
      stages: [
        { id: 'stage-deal-1', name: 'Nova Oportunidade', leadStatus: LeadStatus.Nova_Oportunidade },
      ],
    });
    prismaMock.lead.findMany.mockResolvedValue([
      { id: LEAD_ID, status: LeadStatus.Nova_Oportunidade },
    ]);
    const result = await makeRepo().getBoardLeads(ORG, 'Negocio', 'pipe-deal');
    expect(result.leads).toHaveLength(1);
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
  });
});

describe('PrismaCrm360Repository — concorrência nas transições', () => {
  it('movimentação concorrente (P2025 na guarda otimista) → 409, sem histórico', async () => {
    const stage = makeStage();
    prismaMock.crmPipelineStage.findFirstOrThrow.mockResolvedValue(stage);
    prismaMock.lead.findFirstOrThrow.mockResolvedValue(makePreviousLead());
    prismaMock.lead.update.mockRejectedValue(
      Object.assign(new Error('Record to update not found'), { code: 'P2025' }),
    );

    await expect(makeRepo().updateLeadStage(ORG, LEAD_ID, stage.id)).rejects.toMatchObject({
      statusCode: 409,
    });
    expect(recordStageTransitionMock).not.toHaveBeenCalled();
  });

  it('erro que não é P2025 propaga como está (não vira 409)', async () => {
    const stage = makeStage();
    prismaMock.crmPipelineStage.findFirstOrThrow.mockResolvedValue(stage);
    prismaMock.lead.findFirstOrThrow.mockResolvedValue(makePreviousLead());
    prismaMock.lead.update.mockRejectedValue(new Error('banco indisponível'));

    await expect(makeRepo().updateLeadStage(ORG, LEAD_ID, stage.id)).rejects.toThrow(
      'banco indisponível',
    );
    expect(recordStageTransitionMock).not.toHaveBeenCalled();
  });
});

describe('PrismaCrm360Repository — pipelines ativos/não deletados (4ª frente)', () => {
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

  it('getPipelines não lista soft-deleted e conta leads sem soft-deleted', async () => {
    mockProvisioned();
    prismaMock.crmPipeline.findMany.mockResolvedValue([]);
    await makeRepo().getPipelines(ORG);
    expect(prismaMock.crmPipeline.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { organizationId: ORG, deletedAt: null },
        include: {
          stages: {
            orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
            include: {
              _count: { select: { leads: { where: { deletedAt: null, organizationId: ORG } } } },
            },
          },
        },
      }),
    );
  });

  it('board com pipelineId explícito só aceita pipeline ativo e não deletado', async () => {
    mockProvisioned();
    prismaMock.crmPipeline.findFirst.mockResolvedValue(null);
    await expect(makeRepo().getBoardLeads(ORG, 'Negocio', 'pipe-inativo')).rejects.toMatchObject({
      statusCode: 404,
    });
    expect(prismaMock.crmPipeline.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'pipe-inativo', organizationId: ORG, active: true, deletedAt: null },
      }),
    );
  });

  it('provisionamento: contagem igual mas código padrão faltante cria só o faltante', async () => {
    prismaMock.crmPipeline.findUnique.mockImplementation(async ({ where }: any) => {
      const name = where.organizationId_name.name;
      const isLead = name === 'Funil de Leads';
      const defaults = isLead ? LEAD_STAGES : DEAL_STAGES;
      // Mesmo número de estágios, mas o último código padrão foi trocado por um customizado.
      const stages = defaults.map((s, i) => ({
        id: `stage-${i}`,
        code: i === defaults.length - 1 ? 'customizado' : s.code,
        leadStatus: s.leadStatus,
      }));
      return {
        id: isLead ? 'pipe-lead' : 'pipe-deal',
        name,
        active: true,
        deletedAt: null,
        isDefault: true,
        entity: isLead ? CrmPipelineEntity.Lead : CrmPipelineEntity.Negocio,
        sortOrder: isLead ? 0 : 1,
        organizationId: ORG,
        stages,
      };
    });
    prismaMock.crmPipeline.upsert.mockImplementation(async ({ where }: any) => {
      const name = where.organizationId_name.name;
      const isLead = name === 'Funil de Leads';
      const defaults = isLead ? LEAD_STAGES : DEAL_STAGES;
      return {
        id: isLead ? 'pipe-lead' : 'pipe-deal',
        stages: defaults.slice(0, -1).map((s, i) => ({ id: `stage-${i}`, code: s.code })),
      };
    });
    prismaMock.crmPipelineStage.createMany.mockResolvedValue({ count: 1 });
    prismaMock.crmPipeline.findFirstOrThrow.mockImplementation(async ({ where }: any) => ({
      id: where.id,
      stages: [],
    }));
    prismaMock.lead.count.mockResolvedValue(0);

    await ensureDefaultPipelines(ORG);

    expect(prismaMock.crmPipelineStage.createMany).toHaveBeenCalledTimes(2);
    for (const call of prismaMock.crmPipelineStage.createMany.mock.calls) {
      expect(call[0].data).toHaveLength(1);
    }
    expect(prismaMock.crmPipelineStage.createMany.mock.calls[0][0].data[0].code).toBe(
      LEAD_STAGES[LEAD_STAGES.length - 1].code,
    );
    expect(prismaMock.crmPipelineStage.createMany.mock.calls[1][0].data[0].code).toBe(
      DEAL_STAGES[DEAL_STAGES.length - 1].code,
    );
  });

  it('provisionamento: pipeline default soft-deleted é restaurado pelo upsert', async () => {
    prismaMock.crmPipeline.findUnique.mockImplementation(async ({ where }: any) => {
      const name = where.organizationId_name.name;
      const isLead = name === 'Funil de Leads';
      return {
        id: isLead ? 'pipe-lead' : 'pipe-deal',
        name,
        active: true,
        deletedAt: new Date('2026-12-01'),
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
    prismaMock.crmPipeline.upsert.mockImplementation(async ({ create }: any) => ({
      id: 'pipe-x',
      stages: (create.stages?.create ?? []).map((s: any, i: number) => ({ ...s, id: `s-${i}` })),
    }));
    prismaMock.lead.count.mockResolvedValue(0);

    await ensureDefaultPipelines(ORG);

    expect(prismaMock.crmPipeline.upsert).toHaveBeenCalledTimes(2);
    expect(prismaMock.crmPipeline.upsert.mock.calls[0][0].update).toMatchObject({
      active: true,
      deletedAt: null,
      deletedBy: null,
      deleteReason: null,
    });
  });
});

describe('PrismaCrm360Repository overview/attach — sem soft-deleted nem forecast distorcido (9ª frente)', () => {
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
          probability: s.probability,
        })),
      };
    });
  }

  it('overview filtra atividade/documento soft-deleted e clamp de probabilidade no ponderado', async () => {
    mockProvisioned();
    prismaMock.lead.count.mockResolvedValue(0); // attach: sem órfãos; KPIs zerados
    prismaMock.lead.findMany
      .mockResolvedValueOnce([
        { amount: 1000, probability: 150 },
        { amount: 1000, probability: -20 },
        { amount: 1000, probability: 50 },
      ]) // pipelineValue
      .mockResolvedValueOnce([]); // recentDeals
    prismaMock.activity.count.mockResolvedValue(0);
    prismaMock.activity.findMany.mockResolvedValue([]);
    prismaMock.crmCommercialDocument.count.mockResolvedValue(0);
    prismaMock.lead.groupBy.mockResolvedValue([]);

    const data = await makeRepo().getOverviewData(ORG);

    // 1000*100% + 1000*0% + 1000*50% = 1500 (sem clamp seria 1800)
    expect(data.kpis.weightedPipeline).toBe(1500);
    for (const call of prismaMock.activity.count.mock.calls) {
      expect(call[0].where).toMatchObject({
        deletedAt: null,
        lead: { organizationId: ORG, deletedAt: null },
      });
    }
    expect(prismaMock.activity.findMany.mock.calls[0][0].where).toMatchObject({
      deletedAt: null,
      lead: { organizationId: ORG, deletedAt: null },
    });
    expect(prismaMock.crmCommercialDocument.count.mock.calls[0][0].where).toMatchObject({
      deletedAt: null,
    });
  });

  it('37ª frente: KPI aberto/ganho/perdido considera isWon/isLost da etapa remapeada', async () => {
    mockProvisioned();
    prismaMock.lead.count.mockResolvedValue(0);
    prismaMock.lead.findMany.mockResolvedValue([]);
    prismaMock.activity.count.mockResolvedValue(0);
    prismaMock.activity.findMany.mockResolvedValue([]);
    prismaMock.crmCommercialDocument.count.mockResolvedValue(0);
    prismaMock.lead.groupBy.mockResolvedValue([]);

    await makeRepo().getOverviewData(ORG);

    // Chamadas de count do overview (após as 2 do attach): leads, open, won, lost.
    const countWheres = prismaMock.lead.count.mock.calls.map((c: any[]) => c[0].where);
    const openWhere = countWheres.find((w: any) => w.funnel === LeadFunnel.Negocio && w.OR);
    // Aberto: status aberto E (sem etapa OU etapa não-fechamento) — isWon/isLost
    // com status aberto remapeado não infla openDeals.
    expect(openWhere.OR).toEqual([
      { pipelineStageId: null },
      { pipelineStage: { is: { isWon: false, isLost: false } } },
    ]);
    expect(openWhere.status.notIn).toContain(LeadStatus.Negocios_Ganhos);
    const wonWhere = countWheres.find((w: any) =>
      w.OR?.some((o: any) => o.pipelineStage?.is?.isWon === true),
    );
    expect(wonWhere.OR).toContainEqual({ status: LeadStatus.Negocios_Ganhos });
    const lostWhere = countWheres.find((w: any) =>
      w.OR?.some((o: any) => o.pipelineStage?.is?.isLost === true),
    );
    expect(lostWhere.OR).toContainEqual({ status: LeadStatus.Negocios_Perdidos });
    // isLost só entra com status aberto — cancelado segue fora de lostDeals.
    const lostByStage = lostWhere.OR.find((o: any) => o.pipelineStage?.is?.isLost === true);
    expect(lostByStage.status.notIn).toContain(LeadStatus.Piloto_Logistico_Cancelado);
    // pipelineValue usa o mesmo recorte de aberto.
    const pipelineWhere = prismaMock.lead.findMany.mock.calls[0][0].where;
    expect(pipelineWhere.OR).toEqual(openWhere.OR);
  });

  it('attach de legado preserva probabilidade customizada', async () => {
    mockProvisioned();
    prismaMock.lead.count.mockResolvedValue(3); // há órfãos nos dois funis
    prismaMock.lead.updateMany.mockResolvedValue({ count: 1 });

    await ensureDefaultPipelines(ORG);

    const calls = prismaMock.lead.updateMany.mock.calls.map((c: any[]) => c[0]);
    const withProbability = calls.filter((c: any) => 'probability' in c.data);
    const withoutProbability = calls.filter((c: any) => !('probability' in c.data));
    expect(withProbability.length).toBeGreaterThan(0);
    expect(withoutProbability.length).toBe(withProbability.length);
    // Quem recebe a probabilidade da etapa é só quem estava sem probabilidade.
    for (const call of withProbability) {
      expect(call.where).toMatchObject({ probability: null, pipelineId: null, deletedAt: null });
    }
  });
});

describe('PrismaCrm360Repository ordenação determinística (10ª frente)', () => {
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
          probability: s.probability,
        })),
      };
    });
    prismaMock.lead.count.mockResolvedValue(0);
  }

  const EXPECTED_ORDER = [
    { probability: { sort: 'desc', nulls: 'last' } },
    { updatedAt: 'desc' },
    { id: 'asc' },
  ];

  it('getDeals: probabilidade null por último e desempate por id', async () => {
    prismaMock.lead.findMany.mockResolvedValue([]);
    await makeRepo().getDeals(ORG);
    expect(prismaMock.lead.findMany.mock.calls[0][0].orderBy).toEqual(EXPECTED_ORDER);
  });

  it('board: mesma ordenação determinística', async () => {
    mockProvisioned();
    prismaMock.crmPipeline.findFirst.mockResolvedValue({
      id: 'pipe-deal',
      entity: CrmPipelineEntity.Negocio,
      stages: [],
    });
    prismaMock.lead.findMany.mockResolvedValue([]);
    await makeRepo().getBoardLeads(ORG, 'Negocio');
    const boardCall = prismaMock.lead.findMany.mock.calls.find(
      (c: any[]) => c[0].where?.pipelineId === 'pipe-deal',
    );
    expect(boardCall[0].orderBy).toEqual(EXPECTED_ORDER);
  });

  it('getPipelines: pipelines e estágios com desempate por id', async () => {
    mockProvisioned();
    prismaMock.crmPipeline.findMany.mockResolvedValue([]);
    await makeRepo().getPipelines(ORG);
    const arg = prismaMock.crmPipeline.findMany.mock.calls[0][0];
    expect(arg.orderBy).toEqual([{ sortOrder: 'asc' }, { name: 'asc' }, { id: 'asc' }]);
    expect(arg.include.stages.orderBy).toEqual([{ sortOrder: 'asc' }, { id: 'asc' }]);
  });
});

describe('PrismaCrm360Repository.updateLeadStage — mesma etapa é idempotente (11ª frente)', () => {
  it('mover para a etapa atual sem expectedCloseAt: no-op, sem update/gate/histórico', async () => {
    const stage = makeStage({ leadStatus: LeadStatus.Negocios_Ganhos, isWon: true });
    prismaMock.crmPipelineStage.findFirstOrThrow.mockResolvedValue(stage);
    const current = makePreviousLead({
      pipelineStageId: stage.id,
      status: LeadStatus.Negocios_Ganhos,
      probability: 90, // customizada: não pode virar a da etapa (45)
      closedAt: new Date('2026-12-01'),
    });
    prismaMock.lead.findFirstOrThrow
      .mockResolvedValueOnce(current)
      .mockResolvedValueOnce({ ...current, company: null, contact: null, dealItems: [] });

    const result: any = await makeRepo().updateLeadStage(ORG, LEAD_ID, stage.id);

    expect(result.probability).toBe(90);
    expect(prismaMock.lead.update).not.toHaveBeenCalled();
    expect(ensureManualDealClosureAllowedMock).not.toHaveBeenCalled();
    expect(recordStageTransitionMock).not.toHaveBeenCalled();
    expect(recordLeadFieldChangesMock).not.toHaveBeenCalled();
  });

  it('mesma etapa com expectedCloseAt novo: grava só a data, sem probabilidade/histórico de etapa', async () => {
    const stage = makeStage();
    prismaMock.crmPipelineStage.findFirstOrThrow.mockResolvedValue(stage);
    prismaMock.lead.findFirstOrThrow.mockResolvedValue(
      makePreviousLead({ pipelineStageId: stage.id, probability: 90 }),
    );
    prismaMock.lead.update.mockResolvedValue(
      makeUpdatedLead({ probability: 90, expectedCloseAt: new Date('2027-01-15') }),
    );

    await makeRepo().updateLeadStage(ORG, LEAD_ID, stage.id, '2027-01-15', 'user-1');

    expect(prismaMock.lead.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { expectedCloseAt: new Date('2027-01-15') } }),
    );
    expect(recordStageTransitionMock).not.toHaveBeenCalled();
    expect(recordLeadFieldChangesMock).toHaveBeenCalledTimes(1);
  });

  it('mesma etapa com expectedCloseAt igual ao atual: no-op sem field-change espúrio', async () => {
    const stage = makeStage();
    prismaMock.crmPipelineStage.findFirstOrThrow.mockResolvedValue(stage);
    const current = makePreviousLead({
      pipelineStageId: stage.id,
      expectedCloseAt: new Date('2027-01-15'),
    });
    prismaMock.lead.findFirstOrThrow
      .mockResolvedValueOnce(current)
      .mockResolvedValueOnce({ ...current, company: null, contact: null, dealItems: [] });

    await makeRepo().updateLeadStage(ORG, LEAD_ID, stage.id, '2027-01-15', 'user-1');

    expect(prismaMock.lead.update).not.toHaveBeenCalled();
    expect(recordLeadFieldChangesMock).not.toHaveBeenCalled();
  });

  // FIX-PIPELINES-16: mesma etapa com data nova usa guarda otimista; se o registro
  // moveu/excluiu entre leitura e escrita, P2025 é conflito 409, não 500.
  it('mesma etapa com data nova e P2025 na guarda: 409, sem field-change', async () => {
    const stage = makeStage();
    prismaMock.crmPipelineStage.findFirstOrThrow.mockResolvedValue(stage);
    prismaMock.lead.findFirstOrThrow.mockResolvedValue(
      makePreviousLead({ pipelineStageId: stage.id }),
    );
    prismaMock.lead.update.mockRejectedValue(
      Object.assign(new Error('Record to update not found'), { code: 'P2025' }),
    );

    await expect(
      makeRepo().updateLeadStage(ORG, LEAD_ID, stage.id, '2027-01-15', 'user-1'),
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(recordLeadFieldChangesMock).not.toHaveBeenCalled();
    expect(recordStageTransitionMock).not.toHaveBeenCalled();
  });

  it('mesma etapa com data nova e erro que não é P2025: propaga como está', async () => {
    const stage = makeStage();
    prismaMock.crmPipelineStage.findFirstOrThrow.mockResolvedValue(stage);
    prismaMock.lead.findFirstOrThrow.mockResolvedValue(
      makePreviousLead({ pipelineStageId: stage.id }),
    );
    prismaMock.lead.update.mockRejectedValue(new Error('banco indisponível'));

    await expect(
      makeRepo().updateLeadStage(ORG, LEAD_ID, stage.id, '2027-01-15', 'user-1'),
    ).rejects.toThrow('banco indisponível');
    expect(recordLeadFieldChangesMock).not.toHaveBeenCalled();
  });
});

describe('PrismaCrm360Repository relações inconsistentes sanitizadas (12ª frente)', () => {
  it('getDeals: etapa de outro pipeline e company cross-tenant viram null, deal visível', async () => {
    prismaMock.lead.findMany.mockResolvedValue([
      {
        id: 'deal-1',
        organizationId: ORG,
        funnel: LeadFunnel.Negocio,
        status: LeadStatus.Nova_Oportunidade,
        pipelineId: 'pipe-deal',
        pipelineStageId: 'stage-foreign',
        pipelineStage: { id: 'stage-foreign', pipelineId: 'pipe-outra-org' },
        company: { id: 'co-1', organizationId: 'org-2', deletedAt: null },
        contact: { id: 'ct-1', organizationId: ORG, deletedAt: null },
      },
      {
        id: 'deal-2',
        organizationId: ORG,
        funnel: LeadFunnel.Negocio,
        status: LeadStatus.Nova_Oportunidade,
        pipelineId: 'pipe-deal',
        pipelineStageId: 'stage-1',
        pipelineStage: { id: 'stage-1', pipelineId: 'pipe-deal' },
        company: { id: 'co-2', organizationId: ORG, deletedAt: new Date() },
        contact: null,
      },
    ]);

    const deals: any[] = await makeRepo().getDeals(ORG);

    expect(deals).toHaveLength(2);
    expect(deals[0].pipelineStage).toBeNull();
    expect(deals[0].pipelineStageId).toBeNull();
    expect(deals[0].company).toBeNull();
    expect(deals[0].contact).toMatchObject({ id: 'ct-1' });
    expect(deals[1].pipelineStage).toMatchObject({ id: 'stage-1' });
    expect(deals[1].company).toBeNull(); // soft-deleted
  });

  it('board: lead com etapa de outro pipeline cai sem estágio, não some', async () => {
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
          probability: s.probability,
        })),
      };
    });
    prismaMock.lead.count.mockResolvedValue(0);
    prismaMock.crmPipeline.findFirst.mockResolvedValue({
      id: 'pipe-deal',
      entity: CrmPipelineEntity.Negocio,
      stages: [],
    });
    prismaMock.lead.findMany.mockResolvedValue([
      {
        id: 'deal-1',
        organizationId: ORG,
        funnel: LeadFunnel.Negocio,
        status: LeadStatus.Nova_Oportunidade,
        pipelineId: 'pipe-deal',
        pipelineStageId: 'stage-lead-1',
        pipelineStage: { id: 'stage-lead-1', pipelineId: 'pipe-lead' },
        company: null,
        contact: null,
      },
    ]);

    const board: any = await makeRepo().getBoardLeads(ORG, 'Negocio');

    expect(board.leads).toHaveLength(1);
    expect(board.leads[0].pipelineStage).toBeNull();
    expect(board.leads[0].pipelineStageId).toBeNull();
  });
});

describe('PrismaCrm360Repository.convertLead — lead fechado/probabilidade (13ª frente)', () => {
  function mockDefaultPipelines() {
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
  }

  it('rejeita converter lead já fechado (409) sem reabrir nem gravar timeline', async () => {
    mockDefaultPipelines();
    prismaMock.lead.findFirstOrThrow.mockResolvedValue(
      makePreviousLead({
        funnel: LeadFunnel.Lead,
        status: LeadStatus.Negocios_Perdidos,
        closedAt: new Date('2026-12-01'),
      }),
    );

    await expect(makeRepo().convertLead(ORG, LEAD_ID)).rejects.toMatchObject({
      statusCode: 409,
    });
    expect(prismaMock.lead.update).not.toHaveBeenCalled();
    expect(recordStageTransitionMock).not.toHaveBeenCalled();
  });

  it('preserva probabilidade customizada do lead na conversão', async () => {
    mockDefaultPipelines();
    prismaMock.lead.findFirstOrThrow.mockResolvedValue(
      makePreviousLead({ funnel: LeadFunnel.Lead, probability: 80 }),
    );
    prismaMock.lead.update.mockResolvedValue(makeUpdatedLead({ probability: 80 }));

    await makeRepo().convertLead(ORG, LEAD_ID);

    expect(prismaMock.lead.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ probability: 80 }) }),
    );
  });

  it('lead sem probabilidade recebe a da etapa inicial', async () => {
    mockDefaultPipelines();
    prismaMock.lead.findFirstOrThrow.mockResolvedValue(
      makePreviousLead({ funnel: LeadFunnel.Lead, probability: null }),
    );
    prismaMock.lead.update.mockResolvedValue(makeUpdatedLead());

    await makeRepo().convertLead(ORG, LEAD_ID);

    const data = prismaMock.lead.update.mock.calls[0][0].data;
    expect(data.probability).toBe(DEAL_STAGES[0].probability);
  });
});

describe('PrismaCrm360Repository overview valores/tenant (14ª frente)', () => {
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
          probability: s.probability,
        })),
      };
    });
  }

  it('amount negativo não subtrai pipeline/forecast/stageCounts; foco sanitiza company cross-tenant', async () => {
    mockProvisioned();
    prismaMock.lead.count.mockResolvedValue(0);
    prismaMock.lead.findMany
      .mockResolvedValueOnce([
        { amount: 1000, probability: 50 },
        { amount: -5000, probability: 100 },
      ])
      .mockResolvedValueOnce([]);
    prismaMock.activity.count.mockResolvedValue(0);
    prismaMock.activity.findMany.mockResolvedValue([
      {
        id: 'act-1',
        type: 'Ligacao',
        status: 'Pendente',
        lead: {
          id: LEAD_ID,
          organizationId: ORG,
          status: LeadStatus.Nova_Oportunidade,
          pipelineId: 'pipe-deal',
          pipelineStageId: null,
          company: { id: 'co-1', organizationId: 'org-2', deletedAt: null },
          contact: null,
        },
      },
    ]);
    prismaMock.crmCommercialDocument.count.mockResolvedValue(0);
    prismaMock.lead.groupBy.mockResolvedValue([
      {
        funnel: LeadFunnel.Negocio,
        status: LeadStatus.Nova_Oportunidade,
        _count: { _all: 2 },
        _sum: { amount: -4000 },
      },
    ]);

    const data: any = await makeRepo().getOverviewData(ORG);

    expect(data.kpis.pipelineValue).toBe(1000);
    expect(data.kpis.weightedPipeline).toBe(500);
    expect(data.stageCounts[0].amount).toBe(0);
    expect(data.focusActivities[0].lead.company).toBeNull();
  });
});

describe('attachLegacyRecords precedência de etapa padrão (15ª frente)', () => {
  it('estágio customizado com mesmo leadStatus não rouba attach da etapa padrão', async () => {
    prismaMock.crmPipeline.findUnique.mockImplementation(async ({ where }: any) => {
      const name = where.organizationId_name.name;
      const isLead = name === 'Funil de Leads';
      const defaults = (isLead ? LEAD_STAGES : DEAL_STAGES).map((s, i) => ({
        id: `stage-${isLead ? 'lead' : 'deal'}-${i}`,
        code: s.code,
        leadStatus: s.leadStatus,
        probability: s.probability,
        sortOrder: i,
      }));
      // Customizada duplicando o status da 1ª etapa padrão, com sortOrder menor (vem antes).
      const stages = isLead
        ? defaults
        : [
            {
              id: 'stage-custom',
              code: 'custom-duplicada',
              leadStatus: DEAL_STAGES[0].leadStatus,
              probability: 99,
              sortOrder: -1,
            },
            ...defaults,
          ];
      return {
        id: isLead ? 'pipe-lead' : 'pipe-deal',
        name,
        active: true,
        deletedAt: null,
        isDefault: true,
        entity: isLead ? CrmPipelineEntity.Lead : CrmPipelineEntity.Negocio,
        sortOrder: isLead ? 0 : 1,
        organizationId: ORG,
        stages,
      };
    });
    prismaMock.lead.count.mockResolvedValue(1);
    prismaMock.lead.updateMany.mockResolvedValue({ count: 1 });

    await ensureDefaultPipelines(ORG);

    const dealCalls = prismaMock.lead.updateMany.mock.calls
      .map((c: any[]) => c[0])
      .filter((c: any) => c.data.pipelineId === 'pipe-deal');
    // A primeira escrita para o status duplicado é a da etapa padrão, não a customizada.
    const firstForStatus = dealCalls.find((c: any) => c.where.status === DEAL_STAGES[0].leadStatus);
    expect(firstForStatus.data.pipelineStageId).toBe('stage-deal-0');
  });
});

describe('PrismaCrm360Repository.convertLead — etapa inicial por código (17ª frente)', () => {
  function mockProvisioned(dealStages: unknown[]) {
    prismaMock.crmPipeline.findUnique.mockImplementation(async ({ where }: any) => {
      const name = where.organizationId_name.name;
      const isLead = name === 'Funil de Leads';
      const stages = isLead
        ? LEAD_STAGES.map((s, i) => ({
            id: `stage-lead-${i}`,
            code: s.code,
            leadStatus: s.leadStatus,
            probability: s.probability,
            sortOrder: i,
          }))
        : dealStages;
      return {
        id: isLead ? 'pipe-lead' : 'pipe-deal',
        name,
        active: true,
        deletedAt: null,
        isDefault: true,
        entity: isLead ? CrmPipelineEntity.Lead : CrmPipelineEntity.Negocio,
        sortOrder: isLead ? 0 : 1,
        organizationId: ORG,
        stages,
      };
    });
    prismaMock.lead.count.mockResolvedValue(0); // attachLegacyRecords: nenhum órfão
  }

  function defaultDealStages() {
    return DEAL_STAGES.map((s, i) => ({
      id: `stage-deal-${i}`,
      code: s.code,
      name: s.name,
      leadStatus: s.leadStatus,
      probability: s.probability,
      sortOrder: i,
    }));
  }

  it('etapa customizada de fechamento com sortOrder menor não vira destino da conversão', async () => {
    mockProvisioned([
      {
        id: 'stage-custom-ganho',
        code: 'custom-ganho',
        name: 'Ganho Custom',
        leadStatus: LeadStatus.Negocios_Ganhos,
        probability: 100,
        sortOrder: -1,
      },
      ...defaultDealStages(),
    ]);
    prismaMock.lead.findFirstOrThrow.mockResolvedValue(
      makePreviousLead({ funnel: LeadFunnel.Lead, status: LeadStatus.Reuniao_Agendada }),
    );
    prismaMock.lead.update.mockResolvedValue(makeUpdatedLead({ pipelineStageId: 'stage-deal-0' }));

    await makeRepo().convertLead(ORG, LEAD_ID);

    const data = prismaMock.lead.update.mock.calls[0][0].data;
    expect(data.pipelineStageId).toBe('stage-deal-0');
    expect(data.status).toBe(LeadStatus.Nova_Oportunidade);
    expect(data.closedAt).toBeNull();
  });

  it('etapa inicial padrão remapeada para fechamento: 400, sem converter', async () => {
    const stages = defaultDealStages();
    stages[0] = { ...stages[0], leadStatus: LeadStatus.Negocios_Ganhos };
    mockProvisioned(stages);
    prismaMock.lead.findFirstOrThrow.mockResolvedValue(
      makePreviousLead({ funnel: LeadFunnel.Lead, status: LeadStatus.Reuniao_Agendada }),
    );

    await expect(makeRepo().convertLead(ORG, LEAD_ID)).rejects.toMatchObject({
      statusCode: 400,
    });
    expect(prismaMock.lead.update).not.toHaveBeenCalled();
    expect(recordStageTransitionMock).not.toHaveBeenCalled();
  });
});

describe('PrismaCrm360Repository etapa isWon/isLost com leadStatus aberto (36ª frente)', () => {
  it('mover para etapa isWon remapeada para status aberto: gate CYC-007 e closedAt', async () => {
    const stage = makeStage({ isWon: true, probability: 100 });
    prismaMock.crmPipelineStage.findFirstOrThrow.mockResolvedValue(stage);
    prismaMock.lead.findFirstOrThrow.mockResolvedValue(makePreviousLead());
    prismaMock.lead.update.mockResolvedValue(makeUpdatedLead());

    await makeRepo().updateLeadStage(ORG, LEAD_ID, stage.id, undefined, 'user-1');

    expect(ensureManualDealClosureAllowedMock).toHaveBeenCalledTimes(1);
    expect(prismaMock.lead.update.mock.calls[0][0].data.closedAt).toBeInstanceOf(Date);
  });

  it('mover para etapa isWon sem usuário: 401, sem gravar', async () => {
    const stage = makeStage({ isWon: true, probability: 100 });
    prismaMock.crmPipelineStage.findFirstOrThrow.mockResolvedValue(stage);
    prismaMock.lead.findFirstOrThrow.mockResolvedValue(makePreviousLead());

    await expect(makeRepo().updateLeadStage(ORG, LEAD_ID, stage.id)).rejects.toMatchObject({
      statusCode: 401,
    });
    expect(prismaMock.lead.update).not.toHaveBeenCalled();
  });

  it('mover para etapa isLost remapeada para status aberto: closedAt, sem gate de ganho', async () => {
    const stage = makeStage({ isLost: true, probability: 0 });
    prismaMock.crmPipelineStage.findFirstOrThrow.mockResolvedValue(stage);
    prismaMock.lead.findFirstOrThrow.mockResolvedValue(makePreviousLead());
    prismaMock.lead.update.mockResolvedValue(makeUpdatedLead());

    await makeRepo().updateLeadStage(ORG, LEAD_ID, stage.id, undefined, 'user-1');

    expect(ensureManualDealClosureAllowedMock).not.toHaveBeenCalled();
    expect(prismaMock.lead.update.mock.calls[0][0].data.closedAt).toBeInstanceOf(Date);
  });
});

describe('PrismaCrm360Repository.convertLead — etapa inicial isWon (36ª frente)', () => {
  it('etapa inicial isWon com leadStatus aberto: 400, sem converter', async () => {
    prismaMock.crmPipeline.findUnique.mockImplementation(async ({ where }: any) => {
      const name = where.organizationId_name.name;
      const isLead = name === 'Funil de Leads';
      const stages = (isLead ? LEAD_STAGES : DEAL_STAGES).map((s, i) => ({
        id: `stage-${isLead ? 'lead' : 'deal'}-${i}`,
        code: s.code,
        name: s.name,
        leadStatus: s.leadStatus,
        probability: s.probability,
        sortOrder: i,
        isWon: !isLead && i === 0,
        isLost: false,
      }));
      return {
        id: isLead ? 'pipe-lead' : 'pipe-deal',
        name,
        active: true,
        deletedAt: null,
        isDefault: true,
        entity: isLead ? CrmPipelineEntity.Lead : CrmPipelineEntity.Negocio,
        sortOrder: isLead ? 0 : 1,
        organizationId: ORG,
        stages,
      };
    });
    prismaMock.lead.count.mockResolvedValue(0);
    prismaMock.lead.findFirstOrThrow.mockResolvedValue(
      makePreviousLead({ funnel: LeadFunnel.Lead, status: LeadStatus.Reuniao_Agendada }),
    );

    await expect(makeRepo().convertLead(ORG, LEAD_ID)).rejects.toMatchObject({
      statusCode: 400,
    });
    expect(prismaMock.lead.update).not.toHaveBeenCalled();
    expect(recordStageTransitionMock).not.toHaveBeenCalled();
  });
});
