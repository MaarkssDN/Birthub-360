import { describe, expect, it } from 'vitest';
import type { StageHistoricalConversion } from '../forecast.service.js';
import {
  buildForecastAuditEnvelope,
  type ForecastAuditDealInput,
  type ForecastAuditParams,
} from '../forecastAudit.js';

/**
 * Fixture sintética calculada à mão no desenho da Agente 46
 * (preparacao/46-forecast-auditavel-desenho.md) — critério de aceite da
 * implementação (ressalva R1 do G4 do Silas): mesma base, quatro números.
 * Período 2026-12, meta R$ 100.000. Valores em centavos.
 */
const STAGES: StageHistoricalConversion[] = [
  // X: histórico 20/10 ⇒ efetiva 0,5. Y: sem histórico ⇒ default 0,4.
  // Z: histórico 5/1, credibilidade 0,5 ⇒ 0,5·0,2 + 0,5·0,2 = 0,2.
  { stageId: 'X', defaultProbability: 0.8, historicalEnteredCount: 20, historicalWonCount: 10 },
  { stageId: 'Y', defaultProbability: 0.4, historicalEnteredCount: 0, historicalWonCount: 0 },
  { stageId: 'Z', defaultProbability: 0.2, historicalEnteredCount: 5, historicalWonCount: 1 },
];

const DEALS: ForecastAuditDealInput[] = [
  {
    id: 'W1',
    stageId: 'X',
    valueCents: 2_000_000,
    status: 'WON',
    closedAt: '2026-12-10T12:00:00-03:00',
  },
  {
    id: 'L1',
    stageId: 'X',
    valueCents: 500_000,
    status: 'LOST',
    closedAt: '2026-12-11T12:00:00-03:00',
  },
  {
    id: 'A',
    stageId: 'X',
    valueCents: 3_000_000,
    status: 'OPEN',
    probabilityPercent: 80,
    probabilityOrigin: 'ajustes',
    expectedCloseAt: '2026-12-20T12:00:00-03:00',
  },
  {
    id: 'B',
    stageId: 'Y',
    valueCents: 1_000_000,
    status: 'OPEN',
    probabilityPercent: 40,
    probabilityOrigin: 'etapa',
    expectedCloseAt: '2026-12-20T12:00:00-03:00',
  },
  {
    id: 'C',
    stageId: 'Z',
    valueCents: 1_000_000,
    status: 'OPEN',
    probabilityPercent: 39,
    probabilityOrigin: 'ajustes',
    expectedCloseAt: '2026-12-20T12:00:00-03:00',
  },
  {
    id: 'D',
    stageId: 'Z',
    valueCents: 1_000_000,
    status: 'OPEN',
    probabilityPercent: 9,
    probabilityOrigin: 'ajustes',
    expectedCloseAt: '2026-12-20T12:00:00-03:00',
  },
  {
    id: 'E',
    stageId: 'X',
    valueCents: 5_000_000,
    status: 'OPEN',
    probabilityPercent: 80,
    probabilityOrigin: 'ajustes',
    expectedCloseAt: '2027-01-15T12:00:00-03:00',
  },
  {
    id: 'F',
    stageId: 'Y',
    valueCents: 800_000,
    status: 'OPEN',
    probabilityPercent: 50,
    probabilityOrigin: 'etapa',
    expectedCloseAt: null,
  },
];

function params(overrides: Partial<ForecastAuditParams> = {}): ForecastAuditParams {
  return {
    organizationId: 'org-sintetica',
    period: '2026-12',
    periodStart: '2026-12-01T00:00:00-03:00',
    periodEnd: '2027-01-01T00:00:00-03:00',
    asOf: '2026-12-13T01:00:00-03:00',
    rulesVersion: 'v2',
    goalCents: 10_000_000,
    deals: DEALS,
    stages: STAGES,
    ...overrides,
  };
}

describe('[46 · Sofia] buildForecastAuditEnvelope — fixture do desenho', () => {
  it('reproduz os quatro números calculados à mão', () => {
    const env = buildForecastAuditEnvelope(params());
    expect(env.totals.closedWonPeriodCents).toBe(2_000_000);
    expect(env.totals.grossOpenCents).toBe(11_800_000);
    // A hoje: E (mês seguinte) e F (sem data) vazam para o mês.
    expect(env.totals.forecastTierCurrentCents).toBe(12_190_000);
    expect(env.totals.forecastTierPeriodCents).toBe(6_390_000);
    expect(env.totals.expectedValuePeriodCents).toBe(5_280_000);
    expect(env.totals.weightedAllOpenCents).toBe(7_680_000);
    expect(env.totals.historicalProjectedCents).toBe(7_120_000);
    expect(env.totals.historicalRoundingResidualCents).toBe(0);
    expect(env.attainment.forecastTierCurrent).toBeCloseTo(1.219);
    expect(env.attainment.expectedValuePeriod).toBeCloseTo(0.528);
  });

  it('reconcilia sem resíduo: buckets do período e ajuste de tier', () => {
    const env = buildForecastAuditEnvelope(params());
    const openGrossByBucket = (reason: string) =>
      env.contributions
        .filter((c) => c.status === 'OPEN' && c.buckets.includes(reason as never))
        .reduce((acc, c) => acc + c.valueCents, 0);
    expect(
      openGrossByBucket('incluido_periodo') +
        openGrossByBucket('fora_do_periodo') +
        openGrossByBucket('sem_data_prevista'),
    ).toBe(env.totals.grossOpenCents);
    // A-período − valor esperado = Σ ajustes de tier por deal.
    expect(env.totals.forecastTierPeriodCents - env.totals.expectedValuePeriodCents).toBe(
      env.totals.tierAdjustmentTotalCents,
    );
    // A-hoje − A-período = contribuição tier de E + F.
    const ef = env.contributions
      .filter((c) => c.dealId === 'E' || c.dealId === 'F')
      .reduce((acc, c) => acc + c.tierCurrentCents, 0);
    expect(env.totals.forecastTierCurrentCents - env.totals.forecastTierPeriodCents).toBe(ef);
    const byId = new Map(env.contributions.map((c) => [c.dealId, c]));
    expect(byId.get('E')?.buckets).toContain('fora_do_periodo');
    expect(byId.get('F')?.buckets).toContain('sem_data_prevista');
    expect(byId.get('L1')?.buckets).toContain('perdido');
    // Descontinuidade: B p40 conta cheio, C p39 conta 39%, D p9 conta 0 no tier.
    expect(byId.get('B')?.tierPeriodCents).toBe(1_000_000);
    expect(byId.get('C')?.tierPeriodCents).toBe(390_000);
    expect(byId.get('D')?.tierPeriodCents).toBe(0);
    expect(byId.get('D')?.expectedPeriodCents).toBe(90_000);
  });

  it('fronteiras de tier 9/10/39/40/69/70', () => {
    const deals = [9, 10, 39, 40, 69, 70].map((p) => ({
      id: `P${String(p).padStart(2, '0')}`,
      stageId: 'Y',
      valueCents: 100_000,
      status: 'OPEN' as const,
      probabilityPercent: p,
      expectedCloseAt: '2026-12-20T12:00:00-03:00',
    }));
    const env = buildForecastAuditEnvelope(params({ deals, goalCents: null }));
    expect(env.contributions.map((c) => c.tier)).toEqual([
      'Upside',
      'Pipeline',
      'Pipeline',
      'BestCase',
      'BestCase',
      'Commit',
    ]);
    expect(env.goalCents).toBeNull();
    expect(env.attainment.forecastTierPeriod).toBeNull();
  });

  it('ausência é bucket nomeado, nunca número silencioso', () => {
    const deals: ForecastAuditDealInput[] = [
      {
        id: 'U1',
        stageId: 'desconhecida',
        valueCents: 100_000,
        status: 'OPEN',
        probabilityPercent: 50,
        expectedCloseAt: '2026-12-20T12:00:00-03:00',
      },
      {
        id: 'U2',
        stageId: 'Y',
        valueCents: 100_000,
        status: 'OPEN',
        probabilityPercent: null,
        expectedCloseAt: '2026-12-20T12:00:00-03:00',
      },
      {
        id: 'U3',
        stageId: 'Y',
        valueCents: -5,
        status: 'OPEN',
        probabilityPercent: 50,
        expectedCloseAt: '2026-12-20T12:00:00-03:00',
      },
      {
        id: 'U4',
        stageId: 'Y',
        valueCents: 100_000,
        status: 'OPEN',
        probabilityPercent: 50,
        currency: 'USD',
        expectedCloseAt: '2026-12-20T12:00:00-03:00',
      },
      {
        id: 'U5',
        stageId: 'Y',
        valueCents: 100_000,
        status: 'OPEN',
        probabilityPercent: 140,
        expectedCloseAt: '2026-12-20T12:00:00-03:00',
      },
    ];
    const env = buildForecastAuditEnvelope(params({ deals }));
    const byId = new Map(env.contributions.map((c) => [c.dealId, c]));
    expect(byId.get('U1')?.buckets).toContain('etapa_desconhecida');
    expect(byId.get('U1')?.historicalProbability).toBeNull();
    expect(byId.get('U1')?.historicalCents).toBe(0);
    expect(byId.get('U2')?.buckets).toContain('sem_probabilidade');
    expect(byId.get('U2')?.tierCurrentCents).toBe(0);
    expect(byId.get('U2')?.historicalCents).toBe(40_000);
    expect(byId.get('U3')?.buckets).toContain('valor_invalido');
    expect(byId.get('U4')?.buckets).toContain('moeda_divergente');
    expect(byId.get('U5')?.buckets).toContain('sem_probabilidade');
    // Só U1/U2/U5 são bruto aberto válido na moeda do envelope.
    expect(env.totals.grossOpenCents).toBe(300_000);
  });

  it('determinismo: ordem embaralhada não muda hash nem totais', () => {
    const a = buildForecastAuditEnvelope(params());
    const b = buildForecastAuditEnvelope(
      params({ deals: [...DEALS].reverse(), stages: [...STAGES].reverse() }),
    );
    expect(b.inputHash).toBe(a.inputHash);
    expect(b.totals).toEqual(a.totals);
    expect(b.contributions).toEqual(a.contributions);
    expect(a.inputHash).toMatch(/^[0-9a-f]{64}$/);
    const c = buildForecastAuditEnvelope(params({ goalCents: 1 }));
    expect(c.inputHash).not.toBe(a.inputHash);
  });

  it('marca divergência semântica meta NEW_MRR × unidade do deal (revisão Ravi 40)', () => {
    const divergent = buildForecastAuditEnvelope(
      params({ goalMetric: 'NEW_MRR', amountUnit: 'DEAL_AMOUNT' }),
    );
    expect(divergent.semanticWarnings).toEqual([
      'meta_e_valor_do_deal_com_unidades_divergentes_ou_nao_declaradas',
    ]);
    const undeclared = buildForecastAuditEnvelope(params({ goalMetric: 'NEW_MRR' }));
    expect(undeclared.semanticWarnings).toHaveLength(1);
    const aligned = buildForecastAuditEnvelope(
      params({ goalMetric: 'NEW_MRR', amountUnit: 'NEW_MRR' }),
    );
    expect(aligned.semanticWarnings).toEqual([]);
    expect(aligned.inputHash).not.toBe(divergent.inputHash);
  });

  it('janela inválida falha alto', () => {
    expect(() =>
      buildForecastAuditEnvelope(params({ periodEnd: '2026-12-01T00:00:00-03:00' })),
    ).toThrow(RangeError);
  });
});
