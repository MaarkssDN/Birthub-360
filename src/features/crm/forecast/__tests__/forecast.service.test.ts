import { describe, expect, it } from 'vitest';
import {
  calculateWeightedForecast,
  type ForecastDealInput,
  type StageHistoricalConversion,
} from '../forecast.service.js';

const stage: StageHistoricalConversion = {
  tenantId: 'tenant-1',
  stageId: 'proposal',
  defaultProbability: 0.5,
  historicalEnteredCount: 10,
  historicalWonCount: 4,
};

function deal(overrides: Partial<ForecastDealInput> = {}): ForecastDealInput {
  return {
    id: 'deal-1',
    tenantId: 'tenant-1',
    stageId: 'proposal',
    valueCents: 100_000,
    status: 'OPEN',
    ...overrides,
  };
}

describe('[40 · Ravi] calculateWeightedForecast — tenant e verdade de estado', () => {
  it('calcula projeção de um único tenant', () => {
    const result = calculateWeightedForecast(
      [deal(), deal({ id: 'deal-2', valueCents: 50_000, status: 'WON' })],
      [stage],
    );
    expect(result.tenantId).toBe('tenant-1');
    expect(result.weightedForecastCents).toBe(40_000);
    expect(result.closedWonCents).toBe(50_000);
    expect(result.projectedTotalRevenueCents).toBe(90_000);
  });

  it('rejeita deals de tenants diferentes', () => {
    expect(() =>
      calculateWeightedForecast([deal(), deal({ id: 'deal-2', tenantId: 'tenant-2' })], [stage]),
    ).toThrow(/tenants diferentes/);
  });

  it('rejeita etapa de outro tenant e stageId duplicado', () => {
    expect(() =>
      calculateWeightedForecast([deal()], [{ ...stage, tenantId: 'tenant-2' }]),
    ).toThrow(/tenants diferentes/);
    expect(() => calculateWeightedForecast([deal()], [stage, { ...stage }])).toThrow(
      /stageId duplicado/,
    );
  });

  it('rejeita deal duplicado em vez de contar duas vezes', () => {
    expect(() => calculateWeightedForecast([deal(), deal()], [stage])).toThrow(/deal duplicado/);
  });

  it.each([-1, 10.5, Number.NaN, Number.POSITIVE_INFINITY])(
    'rejeita valueCents inválido (%s) sem mascarar',
    (valueCents) => {
      expect(() => calculateWeightedForecast([deal({ valueCents })], [stage])).toThrow(
        /valueCents/,
      );
    },
  );

  it('rejeita status desconhecido e histórico impossível', () => {
    expect(() =>
      calculateWeightedForecast([deal({ status: 'PENDING' as never })], [stage]),
    ).toThrow(/status desconhecido/);
    expect(() =>
      calculateWeightedForecast([deal()], [{ ...stage, historicalWonCount: 11 }]),
    ).toThrow(/historicalWonCount maior/);
  });
});
