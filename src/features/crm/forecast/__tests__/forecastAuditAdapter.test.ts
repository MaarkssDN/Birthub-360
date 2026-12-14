import { describe, expect, it } from 'vitest';
import { buildForecastAuditEnvelope, type ForecastAuditParams } from '../forecastAudit.js';
import {
  buildCanonicalForecastAuditEnvelope,
  FORECAST_AMOUNT_UNIT,
  FORECAST_GOAL_METRIC,
} from '../forecastAuditAdapter.js';

/**
 * Adapter canônico (Sofia 46, shadow): declara NEW_MRR × NEW_MRR por padrão,
 * nunca sobrescreve declaração explícita e não muda nenhum número.
 * Fixture sintética mínima; meta R$ 100.000 em centavos.
 */
function params(overrides: Partial<ForecastAuditParams> = {}): ForecastAuditParams {
  return {
    organizationId: 'org-sintetica',
    period: '2026-12',
    periodStart: '2026-12-01T00:00:00-03:00',
    periodEnd: '2027-01-01T00:00:00-03:00',
    asOf: '2026-12-13T19:17:00-03:00',
    rulesVersion: 'v2',
    goalCents: 10_000_000,
    deals: [
      {
        id: 'W1',
        stageId: 'X',
        valueCents: 2_000_000,
        status: 'WON',
        closedAt: '2026-12-10T12:00:00-03:00',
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
    ],
    stages: [
      { stageId: 'X', defaultProbability: 0.8, historicalEnteredCount: 20, historicalWonCount: 10 },
    ],
    ...overrides,
  };
}

const WARNING = 'meta_e_valor_do_deal_com_unidades_divergentes_ou_nao_declaradas';

describe('[46 · Sofia] buildCanonicalForecastAuditEnvelope — semântica NEW_MRR shadow', () => {
  it('caminho canônico declara NEW_MRR × NEW_MRR e silencia o aviso', () => {
    const env = buildCanonicalForecastAuditEnvelope(params());
    expect(FORECAST_GOAL_METRIC).toBe('NEW_MRR');
    expect(FORECAST_AMOUNT_UNIT).toBe('NEW_MRR');
    expect(env.goalMetric).toBe('NEW_MRR');
    expect(env.amountUnit).toBe('NEW_MRR');
    expect(env.semanticWarnings).toEqual([]);
  });

  it('nenhum número muda: totais e attainment iguais aos do envelope direto', () => {
    const canonical = buildCanonicalForecastAuditEnvelope(params());
    const direct = buildForecastAuditEnvelope(params());
    expect(canonical.totals).toEqual(direct.totals);
    expect(canonical.attainment).toEqual(direct.attainment);
    expect(canonical.contributions).toEqual(direct.contributions);
    // Só a declaração muda — e o hash a registra.
    expect(canonical.inputHash).not.toBe(direct.inputHash);
    const declared = buildForecastAuditEnvelope(
      params({ goalMetric: 'NEW_MRR', amountUnit: 'NEW_MRR' }),
    );
    expect(canonical.inputHash).toBe(declared.inputHash);
  });

  it('declaração explícita divergente não é sobrescrita: aviso volta', () => {
    const env = buildCanonicalForecastAuditEnvelope(params({ amountUnit: 'DEAL_AMOUNT' }));
    expect(env.goalMetric).toBe('NEW_MRR');
    expect(env.amountUnit).toBe('DEAL_AMOUNT');
    expect(env.semanticWarnings).toEqual([WARNING]);
  });

  it('não declarado explícito (null) não vira declaração silenciosa: aviso volta', () => {
    const env = buildCanonicalForecastAuditEnvelope(params({ amountUnit: null }));
    expect(env.amountUnit).toBeNull();
    expect(env.semanticWarnings).toEqual([WARNING]);
    const noGoalMetric = buildCanonicalForecastAuditEnvelope(params({ goalMetric: null }));
    expect(noGoalMetric.goalMetric).toBeNull();
    expect(noGoalMetric.semanticWarnings).toEqual([WARNING]);
  });
});
