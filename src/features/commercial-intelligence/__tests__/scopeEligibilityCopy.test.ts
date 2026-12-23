import { describe, expect, it } from 'vitest';
import { checkEligibility } from '../application/pipelineEligibility.js';
import type { ScoredDeal } from '../application/scoring/dealScoring.js';
import { applyScope } from '../application/scoring/scopeFilter.js';
import type { DealRow } from '../domain/CommercialIntelligence.js';

function deal(overrides: Partial<DealRow> & { id: string }): DealRow {
  return {
    title: overrides.id,
    amount: 1000,
    owner: 'ana',
    source: 'Site',
    channel: null,
    companyId: null,
    companyName: 'Empresa A',
    companyCnpj: null,
    contactId: null,
    createdAt: new Date('2026-08-01T00:00:00Z'),
    updatedAt: new Date('2026-08-01T00:00:00Z'),
    closedAt: null,
    expectedCloseAt: new Date('2026-09-01T00:00:00Z'),
    lastInteraction: null,
    nextAction: new Date('2026-08-12T00:00:00Z'),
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
    productSkus: ['SKU-1'],
    icp: 'ICP-A',
    ...overrides,
  };
}
function scored(o: Partial<DealRow> & { id: string }): ScoredDeal {
  return {
    deal: deal(o),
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
const ZW = '\u200b';

describe('scopeFilter variante de copia', () => {
  it('filtro e negocio nas duas grafias casam owner/source/icp/produto/empresa', () => {
    const rows = [scored({ id: 'a' }), scored({ id: 'b', owner: 'bruno' })];
    const r = applyScope(rows, {
      month: '2026-08',
      owner: `ａｎａ${ZW}`,
      source: 'Ｓｉｔｅ',
      icp: 'ＩＣＰ-Ａ',
      product: 'ＳＫＵ-１',
      company: `Empresa${ZW} A`,
    });
    expect(r.map((s) => s.deal.id)).toEqual(['a']);
    const r2 = applyScope([scored({ id: 'c', owner: 'ａｎａ', productSkus: ['ＳＫＵ-１'] })], {
      month: '2026-08',
      owner: 'ana',
      product: 'SKU-1',
    });
    expect(r2.map((s) => s.deal.id)).toEqual(['c']);
  });
  it('filtro so-invisivel nao alarga: devolve vazio', () => {
    expect(applyScope([scored({ id: 'a' })], { month: '2026-08', owner: ZW })).toEqual([]);
    expect(applyScope([scored({ id: 'a' })], { month: '2026-08', product: ZW })).toEqual([]);
  });
  it('valor distinto segue fora', () => {
    expect(applyScope([scored({ id: 'a' })], { month: '2026-08', owner: 'ana2' })).toEqual([]);
  });
});

describe('pipelineEligibility variante de copia', () => {
  const now = new Date('2026-08-10T00:00:00Z');
  it('owner so-invisivel conta ausente', () => {
    const r = checkEligibility(deal({ id: 'a', owner: ZW, nextAction: null }), now, 1);
    expect(r.eligible).toBe(false);
    expect(r.reasons).toContain('Sem responsável');
    expect(r.reasons).toContain('Sem próxima ação registrada');
  });
  it('owner real em variante segue elegivel', () => {
    expect(checkEligibility(deal({ id: 'a', owner: 'ａｎａ' }), now, 1).eligible).toBe(true);
  });
});
