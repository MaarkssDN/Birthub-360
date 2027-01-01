import { describe, expect, it } from 'vitest';
import { meetsShadowCriteria, runShadowDay, runShadowWeek } from '../pii-shadow-daily.js';

describe('shadow diário sintético do piloto', () => {
  it('um dia satisfaz os critérios aprovados e só devolve taxas', () => {
    const day = runShadowDay(20261214);
    console.info('shadow day', JSON.stringify(day));
    expect(day.documents).toBe(200);
    expect(day.tier1Recall).toBeGreaterThanOrEqual(0.99);
    expect(day.evaluationLeakage).toBeLessThanOrEqual(0.01);
    expect(day.falsePositiveRate).toBeLessThanOrEqual(0.02);
    expect(day.syntheticCanaryLeakage).toBe(0);
    expect(day.legacyLossRate).toBe(0);
    expect(day.satisfactory).toBe(true);
    expect(day.latencyMsP95).toBeLessThanOrEqual(100);
    expect(JSON.stringify(day)).not.toMatch(/@|CPF|Pix/);
  });

  it('dia 1 do livro (2026-12-13, seed do dia) satisfatório', () => {
    const day = runShadowDay(20261213);
    console.info('shadow ledger day1', JSON.stringify(day));
    expect(day.satisfactory).toBe(true);
  });

  it('semana simulada de 7 seeds agrega sem fingir dias corridos', () => {
    const week = runShadowWeek(20261214, true);
    console.info(
      'shadow week',
      JSON.stringify({
        satisfactoryDays: week.satisfactoryDays,
        criteria: week.criteria,
        divergence: week.days.map((d) => d.divergence),
      }),
    );
    expect(week.days).toHaveLength(7);
    expect(week.simulatedDays).toBe(true);
    expect(week.satisfactoryDays).toBe(7);
    expect(week.criteria).toEqual({ approved: true, failures: [] });
    // Sem CI verde declarado, o critério não aprova.
    expect(runShadowWeek(20261214, false).criteria.approved).toBe(false);
  });

  it('critério único aprova nos limiares exatos e reprova acima', () => {
    const day = runShadowDay(20261214);
    const atLimit = {
      ...day,
      tier1Recall: 0.99,
      evaluationLeakage: 0.01,
      falsePositiveRate: 0.02,
      latencyMsP95: 100,
    };
    expect(meetsShadowCriteria(atLimit)).toBe(true);
    expect(meetsShadowCriteria({ ...atLimit, latencyMsP95: 101 })).toBe(false);
    expect(meetsShadowCriteria({ ...atLimit, tier1Recall: 0.989 })).toBe(false);
    expect(meetsShadowCriteria({ ...atLimit, syntheticCanaryLeakage: 0.001 })).toBe(false);
    expect(meetsShadowCriteria({ ...atLimit, legacyLossRate: 0.001 })).toBe(false);
    expect(meetsShadowCriteria({ ...atLimit, evaluationLeakage: 0.011 })).toBe(false);
    expect(meetsShadowCriteria({ ...atLimit, falsePositiveRate: 0.021 })).toBe(false);
  });
});
