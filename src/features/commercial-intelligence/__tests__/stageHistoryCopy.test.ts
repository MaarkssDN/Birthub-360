import { describe, expect, it } from 'vitest';
import {
  buildStageDurationStats,
  currentStageEntry,
  type ScoredDeal,
  type StageHistoryRow,
  summarizeCloseDateChanges,
} from '../application/scoring/dealScoring.js';
import {
  computeHistoricalStageReach,
  countAdvancedTransitions,
} from '../application/scoring/stageHistoryAnalytics.js';
import type { DealRow, LeadFieldChangeRow } from '../domain/CommercialIntelligence.js';

function scoredDeal(id: string, overrides: Partial<DealRow> = {}): ScoredDeal {
  const deal: DealRow = {
    id,
    title: id,
    amount: 100,
    owner: null,
    source: null,
    channel: null,
    companyId: null,
    companyName: null,
    companyCnpj: null,
    contactId: null,
    createdAt: new Date('2026-08-01T00:00:00Z'),
    updatedAt: new Date('2026-08-01T00:00:00Z'),
    closedAt: null,
    expectedCloseAt: null,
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
    pipelineId: null,
    pipelineStageId: null,
    stageName: null,
    stageSortOrder: null,
    stageProbability: null,
    stageIsWon: false,
    stageIsLost: false,
    productSkus: [],
    icp: null,
    ...overrides,
  };
  return {
    deal,
    forecast: {
      probability: 20,
      weightedValue: 0,
      tier: 'Pipeline',
      positiveFactors: [],
      negativeFactors: [],
    },
    daysInCurrentStage: null,
    agingDays: 0,
    closeDateSlips: null,
  };
}

const row = (overrides: Partial<StageHistoryRow>): StageHistoryRow => ({
  leadId: 'lead-1',
  stageId: 'stage-a',
  stageName: 'A',
  enteredAt: new Date('2026-08-01T00:00:00Z'),
  exitedAt: null,
  ...overrides,
});

describe('histórico de etapas em variante de cópia (FIX-PIPELINES-63)', () => {
  it('transições do mesmo lead nas duas grafias contam como avanço; só-invisível não forma grupo', () => {
    const history = [
      row({ leadId: 'ｌｅａｄ-１', exitedAt: new Date('2026-08-05T00:00:00Z') }),
      row({
        leadId: 'lead\u200b-1',
        stageId: 'stage-b',
        enteredAt: new Date('2026-08-05T00:00:00Z'),
      }),
      row({ leadId: '\u200b\ufeff' }),
      row({ leadId: '\u200b', stageId: 'stage-b', enteredAt: new Date('2026-08-06T00:00:00Z') }),
    ];
    expect(
      countAdvancedTransitions(
        history,
        new Date('2026-08-01T00:00:00Z'),
        new Date('2026-08-31T00:00:00Z'),
      ),
    ).toBe(1);
  });

  it('alcance histórico casa lead/etapa em variante e devolve chave limpa', () => {
    const lost = scoredDeal('lost-1', { stageIsLost: true, stageSortOrder: 3 });
    const history = [row({ leadId: 'ｌｏｓｔ-１', stageId: 'ｓｔａｇｅ-ｐｒｏｐｏｓｔａ' })];
    const reach = computeHistoricalStageReach([lost], history, [
      { id: 'stage-nova', sortOrder: 0 },
      { id: 'ｓｔａｇｅ-ｐｒｏｐｏｓｔａ', sortOrder: 1 },
      { id: '\u200b', sortOrder: 2 },
    ]);
    expect(reach.get('stage-nova')?.count).toBe(1);
    expect(reach.get('stage-proposta')?.count).toBe(1);
    expect(reach.has('\u200b')).toBe(false);
  });

  it('duração média funde etapa nas duas grafias e entrada atual casa parâmetros em variante', () => {
    const history = [
      row({ stageId: 'ｓｔａｇｅ-ａ', exitedAt: new Date('2026-08-03T00:00:00Z') }),
      row({
        leadId: 'lead-2',
        stageId: 'stage-a',
        enteredAt: new Date('2026-08-01T00:00:00Z'),
        exitedAt: new Date('2026-08-05T00:00:00Z'),
      }),
      row({ stageId: '\u200b', exitedAt: new Date('2026-08-09T00:00:00Z') }),
      row({ stageId: 'stage-b', enteredAt: new Date('2026-08-05T00:00:00Z') }),
    ];
    const stats = buildStageDurationStats(history);
    expect(stats.get('stage-a')).toBe(3);
    expect(stats.has('\u200b')).toBe(false);
    expect(currentStageEntry(history, 'ｌｅａｄ-１', 'ｓｔａｇｅ-ｂ')?.stageId).toBe('stage-b');
    expect(currentStageEntry(history, 'lead-1', '\u200b')).toBeNull();
  });

  it('adiamento de data prevista casa lead/campo/datas em variante; só-invisível é descartado', () => {
    const changes = [
      {
        leadId: 'ｌｅａｄ-１',
        field: 'ｅｘｐｅｃｔｅｄＣｌｏｓｅＡｔ',
        previousValue: '２０２６-０８-１０T00:00:00.000Z',
        newValue: '2026-08-20T00:00:00.000Z',
        changedBy: null,
        source: 'test',
        changedAt: new Date('2026-08-02T00:00:00Z'),
      },
      {
        leadId: '\u200b',
        field: 'expectedCloseAt',
        previousValue: '2026-08-10T00:00:00.000Z',
        newValue: '2026-08-20T00:00:00.000Z',
        changedBy: null,
        source: 'test',
        changedAt: new Date('2026-08-02T00:00:00Z'),
      },
    ] as unknown as LeadFieldChangeRow[];
    const stats = summarizeCloseDateChanges(changes);
    expect(stats.get('lead-1')?.slips).toBe(1);
    expect(stats.size).toBe(1);
  });
});
