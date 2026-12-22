import { CrmPipelineEntity, LeadFunnel, LeadStatus } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * FIX-PIPELINES-47 — identidade legada/importada de pipeline/etapa gravada na
 * variante de cópia (fullwidth/zero-width): o provisionamento comparava nome
 * do pipeline e código da etapa crus, então o pipeline padrão variante não
 * era reconhecido (upsert criava um segundo pipeline padrão e as etapas
 * variantes eram recriadas duplicadas), a etapa inicial variante não era
 * achada na conversão, relação consistente na variante era anulada na
 * leitura e reenviar a etapa atual com id variante virava transição real.
 */

const prismaMock = {
  crmPipelineStage: { findFirstOrThrow: vi.fn(), createMany: vi.fn() },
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

const { PrismaCrm360Repository, ensureDefaultPipelines, sanitizeLeadRelations } = await import(
  '../PrismaCrm360Repository.js'
);
const { LEAD_STAGES, DEAL_STAGES } = await import('../defaultPipelineStages.js');

const ORG = 'org-1';

/** Grafia fullwidth da mesma string ASCII (artefato de cópia/importação). */
function fw(value: string): string {
  return value.replace(/[!-~]/g, (char) => String.fromCodePoint(char.charCodeAt(0) + 0xfee0));
}

function variantPipeline(isLead: boolean, overrides: Record<string, unknown> = {}) {
  return {
    id: isLead ? 'pipe-lead-legado' : 'pipe-deal-legado',
    name: isLead ? fw('Funil de Leads') : `${fw('Funil de Neg')}ó${fw('cios')}`,
    active: true,
    deletedAt: null,
    isDefault: true,
    entity: isLead ? CrmPipelineEntity.Lead : CrmPipelineEntity.Negocio,
    sortOrder: isLead ? 0 : 1,
    organizationId: ORG,
    stages: (isLead ? LEAD_STAGES : DEAL_STAGES).map((stage, index) => ({
      id: `stage-legado-${index}`,
      code: `${fw(stage.code)}\u200b`,
      leadStatus: stage.leadStatus,
      probability: stage.probability,
    })),
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  prismaMock.lead.count.mockResolvedValue(0);
});

describe('FIX-PIPELINES-47 — pipeline/etapa legados na variante de cópia', () => {
  it('provisionamento reconhece pipeline e códigos variantes sem duplicar', async () => {
    prismaMock.crmPipeline.findUnique.mockResolvedValue(null);
    prismaMock.crmPipeline.findMany.mockResolvedValue([
      variantPipeline(true),
      variantPipeline(false),
    ]);

    const { leadPipeline, dealPipeline } = await ensureDefaultPipelines(ORG);

    expect(leadPipeline.id).toBe('pipe-lead-legado');
    expect(dealPipeline.id).toBe('pipe-deal-legado');
    expect(prismaMock.crmPipeline.upsert).not.toHaveBeenCalled();
    expect(prismaMock.crmPipeline.update).not.toHaveBeenCalled();
    expect(prismaMock.crmPipelineStage.createMany).not.toHaveBeenCalled();
  });

  it('pipeline variante inativo é restaurado no próprio registro e só cria etapa realmente faltante', async () => {
    const variantLead = variantPipeline(true, { active: false, isDefault: false });
    variantLead.stages = variantLead.stages.slice(1);
    prismaMock.crmPipeline.findUnique.mockImplementation(async ({ where }: any) =>
      where.organizationId_name.name === 'Funil de Leads'
        ? null
        : {
            ...variantPipeline(false),
            id: 'pipe-deal',
            name: 'Funil de Negócios',
            stages: DEAL_STAGES.map((stage, index) => ({
              id: `stage-deal-${index}`,
              code: stage.code,
              leadStatus: stage.leadStatus,
            })),
          },
    );
    prismaMock.crmPipeline.findMany.mockResolvedValue([variantLead]);
    prismaMock.crmPipeline.update.mockResolvedValue({ ...variantLead, active: true });
    prismaMock.crmPipelineStage.createMany.mockResolvedValue({ count: 1 });
    prismaMock.crmPipeline.findFirstOrThrow.mockResolvedValue(variantLead);

    await ensureDefaultPipelines(ORG);

    expect(prismaMock.crmPipeline.upsert).not.toHaveBeenCalled();
    expect(prismaMock.crmPipeline.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'pipe-lead-legado' } }),
    );
    expect(prismaMock.crmPipelineStage.createMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: [expect.objectContaining({ code: LEAD_STAGES[0].code })],
      }),
    );
  });

  it('conversão acha a etapa inicial pelo código variante', async () => {
    prismaMock.crmPipeline.findUnique.mockImplementation(async ({ where }: any) => {
      const isLead = where.organizationId_name.name === 'Funil de Leads';
      const pipeline = variantPipeline(isLead);
      return {
        ...pipeline,
        id: isLead ? 'pipe-lead' : 'pipe-deal',
        name: where.organizationId_name.name,
        stages: pipeline.stages.map((stage, index) => ({
          ...stage,
          id: `stage-${isLead ? 'lead' : 'deal'}-${index}`,
          name: (isLead ? LEAD_STAGES : DEAL_STAGES)[index].name,
          isWon: false,
          isLost: false,
        })),
      };
    });
    prismaMock.lead.findFirstOrThrow.mockResolvedValue({
      id: 'lead-1',
      organizationId: ORG,
      funnel: LeadFunnel.Lead,
      status: LeadStatus.Qualificacao_SDR,
      closedAt: null,
      probability: null,
    });
    prismaMock.lead.update.mockImplementation(async ({ data }: any) => ({
      id: 'lead-1',
      organizationId: ORG,
      status: data.status,
      ...data,
    }));

    await new PrismaCrm360Repository({} as never).convertLead(ORG, 'lead-1');

    expect(prismaMock.lead.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ pipelineStageId: 'stage-deal-0' }),
      }),
    );
  });

  it('relação consistente na variante não é anulada; só-invisível continua inconsistente', () => {
    const lead = {
      organizationId: ORG,
      pipelineId: fw('pipe-deal'),
      pipelineStageId: 'stage-1',
      pipelineStage: { pipelineId: 'pipe-deal' },
      company: { organizationId: `${fw(ORG)}\u200b`, deletedAt: null },
      contact: { organizationId: ORG, deletedAt: null },
    };
    expect(sanitizeLeadRelations(lead)).toBe(lead);

    const ghost = { ...lead, pipelineId: '\u200b\ufeff', pipelineStage: { pipelineId: '\u200b' } };
    const sanitized = sanitizeLeadRelations(ghost);
    expect(sanitized.pipelineStage).toBeNull();
    expect(sanitized.pipelineStageId).toBeNull();
  });

  it('reenviar a etapa atual com id legado variante é no-op idempotente', async () => {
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
    prismaMock.lead.findFirstOrThrow
      .mockResolvedValueOnce({
        id: 'lead-1',
        organizationId: ORG,
        funnel: LeadFunnel.Negocio,
        status: LeadStatus.Proposta_Enviada,
        pipelineStageId: fw('stage-deal-2'),
        expectedCloseAt: null,
      })
      .mockResolvedValueOnce({
        id: 'lead-1',
        organizationId: ORG,
        status: LeadStatus.Proposta_Enviada,
        pipelineStageId: fw('stage-deal-2'),
      });

    await new PrismaCrm360Repository({} as never).updateLeadStage(ORG, 'lead-1', 'stage-deal-2');

    expect(prismaMock.lead.update).not.toHaveBeenCalled();
    expect(recordStageTransitionMock).not.toHaveBeenCalled();
  });
});
