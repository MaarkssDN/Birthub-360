import { describe, expect, it } from 'vitest';
import type { ForecastDealInput, StageHistoricalConversion } from '../forecast.service.js';
import { buildForecastScenariosReport } from '../forecastScenarios.js';

const STAGES: StageHistoricalConversion[] = [
  {
    tenantId: 'tenant-1',
    stageId: 'proposal',
    defaultProbability: 0.5,
    historicalEnteredCount: 0,
    historicalWonCount: 0,
  },
  {
    tenantId: 'tenant-1',
    stageId: 'negotiation',
    defaultProbability: 0.8,
    historicalEnteredCount: 0,
    historicalWonCount: 0,
  },
];

function deal(
  id: string,
  stageId: string,
  valueCents: number,
  status: ForecastDealInput['status'] = 'OPEN',
): ForecastDealInput {
  return { id, tenantId: 'tenant-1', stageId, valueCents, status };
}

describe('[46 · Sofia] N19 forecast com cenários e cobertura de pipeline', () => {
  it('provável é o forecast ponderado; pessimista/otimista a 1 desvio-padrão', () => {
    const report = buildForecastScenariosReport({
      deals: [
        deal('won-1', 'negotiation', 100_000, 'WON'),
        deal('open-a', 'proposal', 200_000),
        deal('open-b', 'negotiation', 100_000),
        deal('lost-1', 'proposal', 999_000, 'LOST'),
      ],
      stages: STAGES,
      goalCents: 400_000,
    });

    // Ponderado: 200k×0,5 + 100k×0,8 = 180k; provável = 100k ganho + 180k.
    expect(report.scenarios.probable.projectedTotalRevenueCents).toBe(280_000);
    // Desvio: hypot(200k×√0,25, 100k×√0,16) = hypot(100k, 40k) ≈ 107.703.
    expect(report.pipelineStdDevCents).toBe(107_703);
    expect(report.scenarios.pessimistic.projectedTotalRevenueCents).toBe(172_297);
    expect(report.scenarios.optimistic.projectedTotalRevenueCents).toBe(387_703);
    expect(report.scenarios.probable.goal.attainmentRatio).toBe(0.7);
    expect(report.assumptions.length).toBeGreaterThan(0);
  });

  it('cobertura compara pipeline bruto e ponderado com a meta restante', () => {
    const report = buildForecastScenariosReport({
      deals: [
        deal('won-1', 'negotiation', 100_000, 'WON'),
        deal('open-a', 'proposal', 200_000),
        deal('open-b', 'negotiation', 100_000),
      ],
      stages: STAGES,
      goalCents: 400_000,
    });

    expect(report.coverage.status).toBe('OPEN_GAP');
    expect(report.coverage.remainingGoalCents).toBe(300_000);
    expect(report.coverage.grossCoverageRatio).toBe(1);
    expect(report.coverage.weightedCoverageRatio).toBe(0.6);
  });

  it('pipeline concentrado num deal só: cenários encostam no piso e no teto', () => {
    const report = buildForecastScenariosReport({
      deals: [deal('only', 'proposal', 200_000)],
      stages: STAGES,
    });

    expect(report.pipelineStdDevCents).toBe(100_000);
    expect(report.scenarios.pessimistic.projectedTotalRevenueCents).toBe(0);
    expect(report.scenarios.probable.projectedTotalRevenueCents).toBe(100_000);
    expect(report.scenarios.optimistic.projectedTotalRevenueCents).toBe(200_000);
    expect(report.coverage.status).toBe('NO_GOAL');
    expect(report.coverage.grossCoverageRatio).toBeNull();
    expect(report.scenarios.probable.goal.status).toBe('NO_GOAL');
  });

  it('sem pipeline aberto, os três cenários são a receita já ganha', () => {
    const report = buildForecastScenariosReport({
      deals: [deal('won-1', 'negotiation', 150_000, 'WON')],
      stages: STAGES,
      goalCents: 100_000,
    });

    expect(report.pipelineStdDevCents).toBe(0);
    for (const scenario of Object.values(report.scenarios)) {
      expect(scenario.projectedTotalRevenueCents).toBe(150_000);
      expect(scenario.goal.status).toBe('EXCEEDED');
    }
    expect(report.coverage.status).toBe('GOAL_ALREADY_COVERED');
    expect(report.coverage.remainingGoalCents).toBe(0);
    expect(report.coverage.grossCoverageRatio).toBeNull();
  });

  it('probabilidade 1 não gera dispersão', () => {
    const report = buildForecastScenariosReport({
      deals: [deal('sure', 'closing', 50_000)],
      stages: [
        {
          tenantId: 'tenant-1',
          stageId: 'closing',
          defaultProbability: 1,
          historicalEnteredCount: 0,
          historicalWonCount: 0,
        },
      ],
    });

    expect(report.pipelineStdDevCents).toBe(0);
    expect(report.scenarios.pessimistic.projectedTotalRevenueCents).toBe(50_000);
    expect(report.scenarios.optimistic.projectedTotalRevenueCents).toBe(50_000);
  });

  it('meta inválida falha explicitamente, sem clamp silencioso', () => {
    for (const goalCents of [0, -1, 1.5, Number.NaN]) {
      expect(() =>
        buildForecastScenariosReport({ deals: [], stages: STAGES, goalCents }),
      ).toThrow(/goalCents/);
    }
  });

  it('herda a validação do forecast: tenants misturados falham', () => {
    expect(() =>
      buildForecastScenariosReport({
        deals: [{ ...deal('x', 'proposal', 10_000), tenantId: 'tenant-2' }],
        stages: STAGES,
      }),
    ).toThrow(/tenants diferentes/);
  });
});
