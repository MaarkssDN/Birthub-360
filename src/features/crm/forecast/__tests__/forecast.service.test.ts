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
    expect(() => calculateWeightedForecast([deal()], [{ ...stage, tenantId: 'tenant-2' }])).toThrow(
      /tenants diferentes/,
    );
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

  it('FIX-CRM-RECEITA-14: id/status de cópia normalizam; só-invisível rejeita', () => {
    const result = calculateWeightedForecast(
      [
        deal({
          id: 'ｄｅａｌ-１',
          tenantId: 'ｔｅｎａｎｔ-１',
          stageId: 'ｐｒｏｐｏｓａｌ',
          status: 'ＯＰＥＮ' as never,
        }),
      ],
      [{ ...stage, tenantId: 'tenant\u200b-1', stageId: 'proposal\ufeff' }],
    );
    expect(result.tenantId).toBe('tenant-1');
    expect(result.stages[0]?.stageId).toBe('proposal');
    expect(result.weightedForecastCents).toBe(40_000);
    expect(() =>
      calculateWeightedForecast([deal(), deal({ id: 'deal\u200b-1' })], [stage]),
    ).toThrow(/deal duplicado/);
    expect(() => calculateWeightedForecast([deal({ id: '\u200b\ufeff' })], [stage])).toThrow(
      /id do deal/,
    );
  });

  it('rejeita valueCents e histórico fora do inteiro seguro, sem perder centavos', () => {
    expect(() =>
      calculateWeightedForecast(
        [deal({ valueCents: Number.MAX_SAFE_INTEGER + 2, status: 'WON' })],
        [stage],
      ),
    ).toThrow(/inteiro seguro/);
    expect(() =>
      calculateWeightedForecast(
        [deal()],
        [{ ...stage, historicalEnteredCount: Number.MAX_SAFE_INTEGER + 2 }],
      ),
    ).toThrow(/inteiro seguro/);
    expect(() =>
      calculateWeightedForecast(
        [
          deal({ valueCents: Number.MAX_SAFE_INTEGER, status: 'WON' }),
          deal({ id: 'deal-2', valueCents: 2, status: 'WON' }),
        ],
        [stage],
      ),
    ).toThrow(/excede o inteiro seguro/);
  });

  it('rejeita deal aberto em etapa sem configuração, sem probabilidade inventada', () => {
    expect(() =>
      calculateWeightedForecast([deal({ stageId: 'etapa-fantasma' })], [stage]),
    ).toThrow(/etapa sem configuração/);
  });

  it('rejeita status desconhecido e histórico impossível', () => {
    expect(() =>
      calculateWeightedForecast([deal({ status: 'PENDING' as never })], [stage]),
    ).toThrow(/status desconhecido/);
    expect(() =>
      calculateWeightedForecast([deal()], [{ ...stage, historicalWonCount: 11 }]),
    ).toThrow(/historicalWonCount maior/);
  });
});
