import { CrmPipelineEntity, LeadStatus } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * FIX-CRM-RECEITA-41 — soft-delete fora dos números de receita.
 * `getDeals`/`updateLeadStage`/`convertLead` já filtravam `deletedAt: null`,
 * mas overview (KPIs, pipelineValue/weighted, recentes, stageCounts,
 * atividades, documentos pendentes), board e a reatribuição de órfãos
 * (`attachLegacyRecords`) não: negócio excluído/fundido na dedup seguia
 * inflando pipeline e conversão e reaparecia no board.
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

function pipeline(entity: CrmPipelineEntity, sortOrder: number, stages: unknown[] = []) {
  return {
    id: `pipe-${entity}`,
    name: entity === CrmPipelineEntity.Lead ? 'Funil de Leads' : 'Funil de Negócios',
    active: true,
    isDefault: true,
    entity,
    sortOrder,
    organizationId: ORG,
    // Fast path de upsertDefaultPipeline exige stages >= lista padrão.
    stages: stages.length
      ? stages
      : Array.from({ length: 20 }, (_, i) => ({ id: `st-${i}`, leadStatus: null })),
  };
}

function mockPipelines(stages?: unknown[]) {
  prismaMock.crmPipeline.findUnique.mockImplementation(async ({ where }: never) => {
    const name = (where as { organizationId_name: { name: string } }).organizationId_name.name;
    return name === 'Funil de Leads'
      ? pipeline(CrmPipelineEntity.Lead, 0, stages)
      : pipeline(CrmPipelineEntity.Negocio, 1, stages);
  });
}

function wheres(mock: ReturnType<typeof vi.fn>): Record<string, unknown>[] {
  return mock.mock.calls.map((call) => (call[0] as { where: Record<string, unknown> }).where);
}

beforeEach(() => {
  vi.clearAllMocks();
  prismaMock.$transaction.mockImplementation(async (ops: unknown[]) =>
    Promise.all(ops as Promise<unknown>[]),
  );
  mockPipelines();
  prismaMock.lead.count.mockResolvedValue(0);
  prismaMock.lead.findMany.mockResolvedValue([]);
  prismaMock.lead.groupBy.mockResolvedValue([]);
  prismaMock.lead.updateMany.mockResolvedValue({ count: 0 });
  prismaMock.activity.count.mockResolvedValue(0);
  prismaMock.activity.findMany.mockResolvedValue([]);
  prismaMock.crmCommercialDocument.count.mockResolvedValue(0);
});

describe('FIX-CRM-RECEITA-41 — soft-delete fora de overview/board', () => {
  it('overview: toda consulta de lead/atividade/documento filtra deletedAt null', async () => {
    const repo = new PrismaCrm360Repository({} as never);
    await repo.getOverviewData(ORG);

    const leadWheres = [...wheres(prismaMock.lead.count), ...wheres(prismaMock.lead.findMany)];
    // 4 counts + pipelineValue + recentes (+ groupBy abaixo); órfãos sem
    // leadStatus não consultam.
    expect(leadWheres.length).toBeGreaterThanOrEqual(6);
    for (const where of leadWheres) expect(where.deletedAt).toBeNull();
    for (const where of wheres(prismaMock.lead.groupBy)) expect(where.deletedAt).toBeNull();
    for (const where of [...wheres(prismaMock.activity.count), ...wheres(prismaMock.activity.findMany)])
      expect(where.deletedAt).toBeNull();
    for (const where of wheres(prismaMock.crmCommercialDocument.count))
      expect(where.deletedAt).toBeNull();
  });

  it('board: leads do board filtram deletedAt null', async () => {
    prismaMock.crmPipeline.findFirst.mockResolvedValue(pipeline(CrmPipelineEntity.Negocio, 1));
    const repo = new PrismaCrm360Repository({} as never);
    await repo.getBoardLeads(ORG, 'Negocio', 'pipe-Negocio');

    const boardWheres = wheres(prismaMock.lead.findMany);
    expect(boardWheres.length).toBeGreaterThanOrEqual(1);
    for (const where of boardWheres) expect(where.deletedAt).toBeNull();
  });

  it('órfão soft-deleted não é reatribuído a pipeline/etapa', async () => {
    const stage = {
      id: 'stage-1',
      leadStatus: LeadStatus.Nova_Oportunidade,
      probability: 15,
      sortOrder: 0,
    };
    // 20 estágios p/ fast path, todos com o mesmo status.
    mockPipelines(Array.from({ length: 20 }, (_, i) => ({ ...stage, id: `stage-${i}` })));
    prismaMock.lead.count.mockResolvedValue(1);
    const repo = new PrismaCrm360Repository({} as never);
    await repo.getPipelines(ORG);

    for (const where of wheres(prismaMock.lead.count)) expect(where.deletedAt).toBeNull();
    expect(prismaMock.lead.updateMany).toHaveBeenCalled();
    for (const where of wheres(prismaMock.lead.updateMany)) expect(where.deletedAt).toBeNull();
  });

  it('getDeals segue filtrando deletedAt null (sem regressão)', async () => {
    const repo = new PrismaCrm360Repository({} as never);
    await repo.getDeals(ORG);
    for (const where of wheres(prismaMock.lead.findMany)) expect(where.deletedAt).toBeNull();
  });
});
