import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildExecutiveOverview } from '../../../src/features/commercial-intelligence/application/queries/executiveOverviewReport.js';
import { createForecastShadowEmitter } from '../../../src/features/crm/forecast/forecastShadow.js';
import type {
  CommercialIntelligenceRepository,
  DealRow,
  StageDefinition,
} from '../../../src/features/commercial-intelligence/domain/CommercialIntelligence.js';
import type { ForecastShadowInput } from '../../../src/shared/contracts/forecastShadow.contract.js';

/**
 * Sofia 46 — shadow do envelope auditável fiado no executiveOverview.
 * Prova: resposta idêntica com/sem shadow, log só com flag ligada,
 * sem PII/dealIds no registro e falha do emissor não quebra o overview.
 */

const NOW = new Date('2026-08-15T12:00:00Z');
const ORG = 'org-shadow';

const STAGES: StageDefinition[] = [
  { id: 'stage-nova', name: 'Nova', code: 'nova', sortOrder: 0, probability: 15, isWon: false, isLost: false },
  { id: 'stage-ganho', name: 'Ganho', code: 'ganho', sortOrder: 1, probability: 100, isWon: true, isLost: false },
];

function deal(overrides: Partial<DealRow> & { id: string }): DealRow {
  return {
    title: 'Deal sintético',
    amount: 1000,
    owner: 'dono@exemplo.com.br',
    source: 'Indicação',
    channel: null,
    companyId: 'company-1',
    companyName: 'Empresa Sintética',
    companyCnpj: null,
    contactId: null,
    createdAt: new Date('2026-08-01T03:00:00Z'),
    updatedAt: new Date('2026-08-05T00:00:00Z'),
    closedAt: null,
    expectedCloseAt: new Date('2026-08-20T00:00:00Z'),
    lastInteraction: new Date('2026-08-13T00:00:00Z'),
    nextAction: new Date('2026-08-18T00:00:00Z'),
    lossReason: null,
    lossObservation: null,
    status: 'Nova_Oportunidade',
    bitrixLeadId: null,
    bitrixDealId: null,
    bitrixSyncStatus: null,
    bitrixSyncError: null,
    bitrixSyncedAt: null,
    pipelineId: 'pipeline-1',
    pipelineStageId: 'stage-nova',
    stageName: 'Nova',
    stageSortOrder: 0,
    stageProbability: 15,
    stageIsWon: false,
    stageIsLost: false,
    productSkus: [],
    icp: null,
    ...overrides,
  };
}

function fakeRepository(): CommercialIntelligenceRepository {
  const deals = [
    deal({ id: 'deal-aberto' }),
    deal({
      id: 'deal-ganho',
      amount: 2000,
      pipelineStageId: 'stage-ganho',
      stageName: 'Ganho',
      stageProbability: 100,
      stageIsWon: true,
      closedAt: new Date('2026-08-10T00:00:00Z'),
    }),
  ];
  return {
    findDeals: async () => deals,
    findDealPipelineStages: async () => STAGES,
    findStageHistory: async () => [],
    findFieldChanges: async () => [],
    getGoals: async () =>
      new Map([
        [
          '2026-08',
          {
            period: '2026-08',
            metric: 'NEW_MRR' as const,
            amount: 10000,
            currency: 'BRL',
            updatedAt: NOW.toISOString(),
            createdBy: null,
          },
        ],
      ]),
  } as unknown as CommercialIntelligenceRepository;
}

afterEach(() => {
  delete process.env.FORECAST_AUDIT_SHADOW_ENABLED;
});

describe('forecast shadow no executiveOverview', () => {
  it('flag desligada (default): emissor não é chamado e resposta é a mesma', async () => {
    const emitter = vi.fn<(input: ForecastShadowInput) => void>();
    const semShadow = await buildExecutiveOverview(fakeRepository(), ORG, { month: '2026-08' }, NOW);
    const comEmissor = await buildExecutiveOverview(
      fakeRepository(),
      ORG,
      { month: '2026-08' },
      NOW,
      { forecastShadowEmitter: emitter },
    );
    expect(emitter).not.toHaveBeenCalled();
    expect(comEmissor).toEqual(semShadow);
  });

  it('flag ligada: emite com mesmos inputs, resposta inalterada, escopo sem PII', async () => {
    process.env.FORECAST_AUDIT_SHADOW_ENABLED = 'true';
    const emitter = vi.fn<(input: ForecastShadowInput) => void>();
    const semShadow = await buildExecutiveOverview(fakeRepository(), ORG, { month: '2026-08' }, NOW);
    const comShadow = await buildExecutiveOverview(
      fakeRepository(),
      ORG,
      { month: '2026-08', owner: 'dono@exemplo.com.br', company: 'Empresa Sintética' },
      NOW,
      { forecastShadowEmitter: emitter },
    );
    expect(comShadow).toEqual(semShadow);
    expect(emitter).toHaveBeenCalledTimes(1);
    const input = emitter.mock.calls[0][0];
    expect(input.organizationId).toBe(ORG);
    expect(input.period).toBe('2026-08');
    expect(input.goalCents).toBe(1_000_000);
    expect(input.deals).toHaveLength(2);
    expect(input.scope).toMatchObject({ owner: 'filtrado', company: 'filtrado' });
    const serialized = JSON.stringify(input.scope);
    expect(serialized).not.toContain('dono@exemplo.com.br');
    expect(serialized).not.toContain('Empresa Sintética');
  });

  it('emissor que lança não quebra o overview', async () => {
    process.env.FORECAST_AUDIT_SHADOW_ENABLED = 'true';
    const overview = await buildExecutiveOverview(fakeRepository(), ORG, { month: '2026-08' }, NOW, {
      forecastShadowEmitter: () => {
        throw new Error('falha sintética do emissor');
      },
    });
    expect(overview.closedAmount).toBe(2000);
    expect(overview.period).toBe('2026-08');
  });

  it('emissor real gera log forecast_audit_shadow sem dealIds/PII', async () => {
    process.env.FORECAST_AUDIT_SHADOW_ENABLED = 'true';
    const records: Array<Record<string, unknown>> = [];
    await buildExecutiveOverview(fakeRepository(), ORG, { month: '2026-08' }, NOW, {
      forecastShadowEmitter: createForecastShadowEmitter((record) => records.push(record)),
    });
    expect(records).toHaveLength(1);
    const record = records[0];
    expect(record.event).toBe('forecast_audit_shadow');
    expect(record.goalMetric).toBe('NEW_MRR');
    expect(record.amountUnit).toBe('NEW_MRR');
    expect(record.semanticWarnings).toEqual([]);
    const serialized = JSON.stringify(record);
    expect(serialized).not.toContain('deal-aberto');
    expect(serialized).not.toContain('deal-ganho');
    expect(serialized).not.toContain('dono@exemplo.com.br');
    expect(serialized).not.toContain('Empresa Sintética');
  });
});
