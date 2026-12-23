import { describe, expect, it } from 'vitest';
import { buildChannelAttribution } from '../application/queries/channelAttributionReport.js';
import { buildCloseDateIntelligence } from '../application/queries/closeDateIntelligenceReport.js';
import { buildPerformance } from '../application/queries/performanceReport.js';
import { buildPipelineCreation } from '../application/queries/pipelineCreationReport.js';
import { buildSellerBenchmark } from '../application/queries/sellerBenchmarkReport.js';
import type {
  CommercialIntelligenceRepository,
  DealRow,
  LeadFieldChangeRow,
  StageDefinition,
} from '../domain/CommercialIntelligence.js';

const NOW = new Date('2026-08-15T12:00:00Z');
const ZW = '\u200b';
const STAGES: StageDefinition[] = [
  {
    id: 'nova',
    name: 'Nova',
    code: 'nova',
    sortOrder: 0,
    probability: 15,
    isWon: false,
    isLost: false,
  },
  {
    id: 'ganho',
    name: 'Ganhos',
    code: 'ganho',
    sortOrder: 1,
    probability: 100,
    isWon: true,
    isLost: false,
  },
];

function deal(overrides: Partial<DealRow> & { id: string }): DealRow {
  return {
    title: overrides.id,
    amount: 1000,
    owner: 'ana',
    source: 'Site',
    channel: 'Organico',
    companyId: null,
    companyName: null,
    companyCnpj: null,
    contactId: null,
    createdAt: new Date('2026-08-05T12:00:00Z'),
    updatedAt: new Date('2026-08-05T00:00:00Z'),
    closedAt: null,
    expectedCloseAt: new Date('2026-09-01T00:00:00Z'),
    lastInteraction: null,
    nextAction: null,
    lossReason: null,
    lossObservation: null,
    status: 'Nova_Oportunidade',
    bitrixLeadId: null,
    bitrixDealId: null,
    bitrixSyncStatus: null,
    bitrixSyncError: null,
    bitrixSyncedAt: null,
    pipelineId: 'pipeline-1',
    pipelineStageId: 'nova',
    stageName: 'Nova',
    stageSortOrder: 0,
    stageProbability: 15,
    stageIsWon: false,
    stageIsLost: false,
    productSkus: ['SKU-1'],
    icp: null,
    ...overrides,
  };
}
function won(overrides: Partial<DealRow> & { id: string }): DealRow {
  return deal({
    pipelineStageId: 'ganho',
    stageName: 'Ganhos',
    stageIsWon: true,
    closedAt: new Date('2026-08-10T00:00:00Z'),
    ...overrides,
  });
}
function repo(deals: DealRow[], fieldChanges: LeadFieldChangeRow[] = []) {
  return {
    findDeals: async () => deals,
    findDealPipelineStages: async () => STAGES,
    findStageHistory: async () => [],
    findFieldChanges: async () => fieldChanges,
    getGoal: async () => null,
    findFirstCompletedActivityDates: async () => new Map(),
  } as unknown as CommercialIntelligenceRepository;
}

describe('agrupamentos dos relatorios na variante de copia', () => {
  it('pipeline criado: origem/vendedor nas duas grafias contam uma vez, so-invisivel vira Nao informado', async () => {
    const r = await buildPipelineCreation(
      repo([
        deal({ id: 'a', amount: 100 }),
        deal({ id: 'b', amount: 200, owner: `ａｎａ${ZW}`, source: 'Ｓｉｔｅ' }),
        deal({ id: 'c', amount: 50, owner: ZW, source: ZW }),
      ]),
      'org',
      { month: '2026-08' },
      NOW,
    );
    expect(r.byOwner).toEqual([
      { label: 'ana', count: 2, amount: 300 },
      { label: 'Não informado', count: 1, amount: 50 },
    ]);
    expect(r.bySource).toEqual([
      { label: 'Site', count: 2, amount: 300 },
      { label: 'Não informado', count: 1, amount: 50 },
    ]);
  });

  it('atribuicao: canal/origem nas duas grafias contam uma vez, so-invisivel vira Nao informado', async () => {
    const r = await buildChannelAttribution(
      repo([
        won({ id: 'a', amount: 100 }),
        won({ id: 'b', amount: 200, channel: `Ｏｒｇａｎｉｃｏ${ZW}`, source: 'Ｓｉｔｅ' }),
        won({ id: 'c', amount: 50, channel: ZW, source: ZW }),
      ]),
      'org',
      { month: '2026-08' },
      NOW,
    );
    expect(r.byChannel.map((x) => [x.label, x.wonCount, x.wonAmount])).toEqual([
      ['Organico', 2, 300],
      ['Não informado', 1, 50],
    ]);
    expect(r.bySource.map((x) => [x.label, x.wonCount, x.wonAmount])).toEqual([
      ['Site', 2, 300],
      ['Não informado', 1, 50],
    ]);
  });

  it('benchmark: vendedor nas duas grafias e um so, so-invisivel nao vira vendedor fantasma', async () => {
    const r = await buildSellerBenchmark(
      repo([
        won({ id: 'a', amount: 100 }),
        won({ id: 'b', amount: 200, owner: `ａｎａ${ZW}` }),
        won({ id: 'c', amount: 50, owner: ZW }),
      ]),
      'org',
      { month: '2026-08' },
      NOW,
    );
    expect(r.sellers.map((s) => [s.owner, s.wonCount])).toEqual([['ana', 2]]);
  });

  it('close date: dono/produto/etapa nas duas grafias agrupam, so-invisivel vira Nao informado', async () => {
    const changes: LeadFieldChangeRow[] = ['a', 'b', 'c'].map((leadId) => ({
      leadId,
      field: 'expectedCloseAt',
      previousValue: '2026-08-20T00:00:00Z',
      newValue: '2026-09-01T00:00:00Z',
      changedAt: new Date('2026-08-05T00:00:00Z'),
    }));
    const r = await buildCloseDateIntelligence(
      repo(
        [
          deal({ id: 'a', amount: 100 }),
          deal({
            id: 'b',
            amount: 200,
            owner: 'ａｎａ',
            productSkus: ['ＳＫＵ-１'],
            stageName: 'Ｎｏｖａ',
          }),
          deal({ id: 'c', amount: 50, owner: ZW, productSkus: [ZW], stageName: ZW }),
        ],
        changes,
      ),
      'org',
      { month: '2026-08' },
      NOW,
    );
    expect(r.byOwner.map((x) => [x.label, x.dealsWithSlips])).toEqual([
      ['ana', 2],
      ['Não informado', 1],
    ]);
    expect(r.byProduct.map((x) => [x.label, x.dealsWithSlips])).toEqual([
      ['SKU-1', 2],
      ['Não informado', 1],
    ]);
    expect(r.byStage.map((x) => [x.label, x.dealsWithSlips])).toEqual([
      ['Nova', 2],
      ['Não informado', 1],
    ]);
  });

  it('performance: empresa nas duas grafias concentra uma vez e etapa em variante conta no funil', async () => {
    const r = await buildPerformance(
      repo([
        won({ id: 'a', amount: 100, companyId: 'emp-1', companyName: 'Empresa A' }),
        won({
          id: 'b',
          amount: 200,
          companyId: `ｅｍｐ-１${ZW}`,
          companyName: 'Ｅｍｐｒｅｓａ Ａ',
        }),
        won({ id: 'c', amount: 50, companyId: ZW, companyName: ZW }),
        deal({ id: 'd', amount: 10, pipelineStageId: 'ｎｏｖａ' }),
      ]),
      'org',
      { month: '2026-08' },
      NOW,
    );
    expect(
      r.revenueConcentration.topClients.map((c) => [c.companyId, c.companyName, c.amount]),
    ).toEqual([
      ['emp-1', 'Empresa A', 300],
      [null, null, 50],
    ]);
    expect(r.funnel.find((f) => f.stageId === 'nova')?.count).toBe(4);
  });
});
