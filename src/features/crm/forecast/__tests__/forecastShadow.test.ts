import { describe, expect, it } from 'vitest';
import type { ForecastAuditParams } from '../forecastAudit.js';
import { buildForecastGoalReport } from '../forecastGoal.js';
import { buildForecastShadowReport, forecastShadowLogRecord } from '../forecastShadow.js';

/**
 * Fiação shadow (Sofia 46): mesmos inputs do relatório exibido, envelope
 * gerado ao lado, nenhum número exibido muda e o log não carrega ids.
 */
function params(overrides: Partial<ForecastAuditParams> = {}): ForecastAuditParams {
  return {
    organizationId: 'org-sintetica',
    period: '2026-12',
    periodStart: '2026-12-01T00:00:00-03:00',
    periodEnd: '2027-01-01T00:00:00-03:00',
    asOf: '2026-12-13T21:51:00-03:00',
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
      {
        id: 'L1',
        stageId: 'X',
        valueCents: 500_000,
        status: 'LOST',
      },
    ],
    stages: [
      { stageId: 'X', defaultProbability: 0.8, historicalEnteredCount: 20, historicalWonCount: 10 },
    ],
    ...overrides,
  };
}

describe('[46 · Sofia] buildForecastShadowReport — fiação shadow', () => {
  it('número exibido inalterado: report idêntico ao buildForecastGoalReport', () => {
    const input = params();
    const { report } = buildForecastShadowReport({ ...input, elapsedFraction: 0.5 });
    const displayed = buildForecastGoalReport({
      deals: input.deals,
      stages: input.stages,
      goalCents: input.goalCents,
      elapsedFraction: 0.5,
    });
    expect(report).toEqual(displayed);
  });

  it('envelope shadow gerado: declaração canônica, totais e hash presentes', () => {
    const { shadow } = buildForecastShadowReport(params());
    expect(shadow.goalMetric).toBe('NEW_MRR');
    expect(shadow.amountUnit).toBe('NEW_MRR');
    expect(shadow.semanticWarnings).toEqual([]);
    expect(shadow.inputHash).toMatch(/^[0-9a-f]{64}$/);
    expect(shadow.totals.closedWonPeriodCents).toBe(2_000_000);
    expect(shadow.buckets).toContainEqual({ reason: 'perdido', count: 1, grossCents: 500_000 });
  });

  it('semanticWarnings preservados quando declaração diverge', () => {
    const { shadow } = buildForecastShadowReport(params({ amountUnit: 'DEAL_AMOUNT' }));
    expect(shadow.semanticWarnings).toEqual([
      'meta_e_valor_do_deal_com_unidades_divergentes_ou_nao_declaradas',
    ]);
  });

  it('log shadow sem PII nem ids de deal', () => {
    const { shadow } = buildForecastShadowReport(params());
    const record = forecastShadowLogRecord(shadow);
    const serialized = JSON.stringify(record);
    expect(record.event).toBe('forecast_audit_shadow');
    expect(serialized).not.toContain('"W1"');
    expect(serialized).not.toContain('dealIds');
    expect(serialized).not.toContain('contributions');
  });
});
