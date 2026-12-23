import { describe, expect, it } from 'vitest';
import { computeAiProbabilityAdjustment } from '../forecastAdjustment.js';

describe('computeAiProbabilityAdjustment', () => {
  it('usa 50% como ponto de partida quando o CRM não tem probabilidade preenchida', () => {
    const result = computeAiProbabilityAdjustment({ crmProbability: null, dealHealthScore: 50 });
    expect(result.probabilityAi).toBe(50);
    expect(result.reasons[0]).toContain('50%');
  });

  it('parte da probabilidade real do CRM, nunca a ignora', () => {
    const result = computeAiProbabilityAdjustment({ crmProbability: 30, dealHealthScore: 50 });
    expect(result.probabilityAi).toBe(30);
    expect(result.reasons[0]).toContain('30%');
  });

  it('Health Score acima da média ajusta a probabilidade PARA CIMA, com motivo explícito', () => {
    const result = computeAiProbabilityAdjustment({ crmProbability: 50, dealHealthScore: 100 });
    // (100-50)*0.3 = 15, exatamente o teto
    expect(result.probabilityAi).toBe(65);
    expect(result.reasons.some((r) => r.includes('+15pp'))).toBe(true);
  });

  it('Health Score abaixo da média ajusta a probabilidade PARA BAIXO, com motivo explícito', () => {
    const result = computeAiProbabilityAdjustment({ crmProbability: 50, dealHealthScore: 0 });
    expect(result.probabilityAi).toBe(35);
    expect(result.reasons.some((r) => r.includes('-15pp'))).toBe(true);
  });

  it('nunca sai do intervalo [0, 100] mesmo em extremos', () => {
    const high = computeAiProbabilityAdjustment({ crmProbability: 95, dealHealthScore: 100 });
    expect(high.probabilityAi).toBeLessThanOrEqual(100);

    const low = computeAiProbabilityAdjustment({ crmProbability: 5, dealHealthScore: 0 });
    expect(low.probabilityAi).toBeGreaterThanOrEqual(0);
  });

  it('entrada não finita não gera probabilityAi NaN', () => {
    const result = computeAiProbabilityAdjustment({
      crmProbability: Number.NaN,
      dealHealthScore: Number.POSITIVE_INFINITY,
    });
    expect(result.probabilityAi).toBe(50);
    expect(result.reasons.join(' ')).not.toContain('NaN');
  });

  it('razões exibem probabilidade e health inteiros', () => {
    const result = computeAiProbabilityAdjustment({ crmProbability: 30.6, dealHealthScore: 80.4 });
    expect(result.reasons.join(' ')).toContain('(31%)');
    expect(result.reasons.join(' ')).toContain('(80/100)');
    expect(result.reasons.join(' ')).not.toContain('30.6');
    const frac = computeAiProbabilityAdjustment({ crmProbability: 30.4, dealHealthScore: 52 });
    expect(frac.probabilityAi).toBe(31);
    expect(frac.reasons.join(' ')).toContain('+1pp');
    const neutro = computeAiProbabilityAdjustment({ crmProbability: 30, dealHealthScore: 51.6 });
    expect(neutro.reasons.join(' ')).toContain('não desloca');
  });

  it('reasons limitadas e declaram a probabilidade resultante', () => {
    const result = computeAiProbabilityAdjustment({ crmProbability: 90, dealHealthScore: 100 });
    expect(result.reasons.length).toBeLessThanOrEqual(10);
    expect(result.reasons.every((r) => r.length <= 500)).toBe(true);
    expect(result.reasons.join(' ')).toContain(`Probabilidade IA resultante: ${result.probabilityAi}%`);
  });

  it('sempre devolve pelo menos uma razão — nunca um ajuste sem explicação', () => {
    const result = computeAiProbabilityAdjustment({ crmProbability: 60, dealHealthScore: 50 });
    expect(result.reasons.length).toBeGreaterThan(0);
  });

  it('clamp inferior declarado nas razões', () => {
    const result = computeAiProbabilityAdjustment({ crmProbability: 5, dealHealthScore: 0 });
    expect(result.probabilityAi).toBe(0);
    expect(result.reasons.join(' ')).toContain('limitado a 0%');
  });

  it('clamp superior declarado nas razões', () => {
    const result = computeAiProbabilityAdjustment({ crmProbability: 95, dealHealthScore: 100 });
    expect(result.probabilityAi).toBe(100);
    expect(result.reasons.join(' ')).toContain('limitado a 100%');
  });

  it('CRM nulo parte do neutro declarado', () => {
    const result = computeAiProbabilityAdjustment({ crmProbability: null, dealHealthScore: 50 });
    expect(result.probabilityAi).toBe(50);
    expect(result.reasons.join(' ')).toContain('sem probabilidade preenchida');
  });

  it('entrada não finita não gera NaN', () => {
    const result = computeAiProbabilityAdjustment({ crmProbability: Number.NaN, dealHealthScore: Number.POSITIVE_INFINITY });
    expect(Number.isFinite(result.probabilityAi)).toBe(true);
    expect(result.probabilityAi).toBe(50);
  });

  it('health nulo não desloca a probabilidade', () => {
    const result = computeAiProbabilityAdjustment({ crmProbability: 70, dealHealthScore: null });
    expect(result.probabilityAi).toBe(70);
    expect(result.reasons.join(' ')).toContain('70%');
  });

  it('CRM acima de 100 é limitado', () => {
    const result = computeAiProbabilityAdjustment({ crmProbability: 150, dealHealthScore: null } as any);
    expect(result.probabilityAi).toBeLessThanOrEqual(100);
    expect(result.probabilityAi).toBeGreaterThanOrEqual(0);
  });

  it('CRM negativo é limitado', () => {
    const result = computeAiProbabilityAdjustment({ crmProbability: -50, dealHealthScore: null } as any);
    expect(result.probabilityAi).toBeGreaterThanOrEqual(0);
    expect(result.probabilityAi).toBeLessThanOrEqual(100);
  });

  it('health acima de 100 é limitado', () => {
    const result = computeAiProbabilityAdjustment({ crmProbability: 50, dealHealthScore: 500 } as any);
    expect(result.probabilityAi).toBeLessThanOrEqual(100);
    expect(result.probabilityAi).toBeGreaterThanOrEqual(0);
  });

  it('health negativo é limitado', () => {
    const result = computeAiProbabilityAdjustment({ crmProbability: 50, dealHealthScore: -500 } as any);
    expect(result.probabilityAi).toBeLessThanOrEqual(100);
    expect(result.probabilityAi).toBeGreaterThanOrEqual(0);
  });

  it('health não finito não gera NaN', () => {
    const result = computeAiProbabilityAdjustment({ crmProbability: 50, dealHealthScore: Number.NaN } as any);
    expect(Number.isFinite(result.probabilityAi)).toBe(true);
  });

  it('CRM não finito não gera NaN', () => {
    const result = computeAiProbabilityAdjustment({ crmProbability: Number.NaN, dealHealthScore: 50 } as any);
    expect(Number.isFinite(result.probabilityAi)).toBe(true);
  });

  it('health infinito não gera NaN', () => {
    const result = computeAiProbabilityAdjustment({ crmProbability: 50, dealHealthScore: Number.POSITIVE_INFINITY } as any);
    expect(Number.isFinite(result.probabilityAi)).toBe(true);
  });

  it('CRM infinito não gera NaN', () => {
    const result = computeAiProbabilityAdjustment({ crmProbability: Number.POSITIVE_INFINITY, dealHealthScore: 50 } as any);
    expect(Number.isFinite(result.probabilityAi)).toBe(true);
  });

  it('health -infinito não gera NaN', () => {
    const result = computeAiProbabilityAdjustment({ crmProbability: 50, dealHealthScore: Number.NEGATIVE_INFINITY } as any);
    expect(Number.isFinite(result.probabilityAi)).toBe(true);
  });

  it('CRM -infinito não gera NaN', () => {
    const result = computeAiProbabilityAdjustment({ crmProbability: Number.NEGATIVE_INFINITY, dealHealthScore: 50 } as any);
    expect(Number.isFinite(result.probabilityAi)).toBe(true);
  });

  it('CRM string não gera NaN', () => {
    const result = computeAiProbabilityAdjustment({ crmProbability: '80', dealHealthScore: 50 } as any);
    expect(Number.isFinite(result.probabilityAi)).toBe(true);
  });

  it('health string não gera NaN', () => {
    const result = computeAiProbabilityAdjustment({ crmProbability: 50, dealHealthScore: '80' } as any);
    expect(Number.isFinite(result.probabilityAi)).toBe(true);
  });

  it('CRM booleano não gera NaN', () => {
    const result = computeAiProbabilityAdjustment({ crmProbability: true, dealHealthScore: 50 } as any);
    expect(Number.isFinite(result.probabilityAi)).toBe(true);
  });

  it('health booleano não gera NaN', () => {
    const result = computeAiProbabilityAdjustment({ crmProbability: 50, dealHealthScore: true } as any);
    expect(Number.isFinite(result.probabilityAi)).toBe(true);
  });

  it('CRM null não gera NaN', () => {
    const result = computeAiProbabilityAdjustment({ crmProbability: null, dealHealthScore: 50 } as any);
    expect(Number.isFinite(result.probabilityAi)).toBe(true);
  });

  it('health null não gera NaN', () => {
    const result = computeAiProbabilityAdjustment({ crmProbability: 50, dealHealthScore: null } as any);
    expect(Number.isFinite(result.probabilityAi)).toBe(true);
  });

  it('CRM undefined não gera NaN', () => {
    const result = computeAiProbabilityAdjustment({ crmProbability: undefined, dealHealthScore: 50 } as any);
    expect(Number.isFinite(result.probabilityAi)).toBe(true);
  });

  it('health undefined não gera NaN', () => {
    const result = computeAiProbabilityAdjustment({ crmProbability: 50, dealHealthScore: undefined } as any);
    expect(Number.isFinite(result.probabilityAi)).toBe(true);
  });

  it('CRM array não gera NaN', () => {
    const result = computeAiProbabilityAdjustment({ crmProbability: [50], dealHealthScore: 50 } as any);
    expect(Number.isFinite(result.probabilityAi)).toBe(true);
  });

  it('health array não gera NaN', () => {
    const result = computeAiProbabilityAdjustment({ crmProbability: 50, dealHealthScore: [50] } as any);
    expect(Number.isFinite(result.probabilityAi)).toBe(true);
  });

  it('CRM object não gera NaN', () => {
    const result = computeAiProbabilityAdjustment({ crmProbability: {}, dealHealthScore: 50 } as any);
    expect(Number.isFinite(result.probabilityAi)).toBe(true);
  });

  it('health object não gera NaN', () => {
    const r = computeAiProbabilityAdjustment({ crmProbability: 50, dealHealthScore: { value: 50 } } as any);
    expect(Number.isFinite(r.probabilityAi)).toBe(true);
  });

  it('CRM Date não gera NaN', () => {
    const result = computeAiProbabilityAdjustment({ crmProbability: new Date(), dealHealthScore: 50 } as any);
    expect(Number.isFinite(result.probabilityAi)).toBe(true);
  });

  it('health Date não gera NaN', () => {
    const r = computeAiProbabilityAdjustment({ crmProbability: 50, dealHealthScore: new Date() } as any);
    expect(Number.isFinite(r.probabilityAi)).toBe(true);
  });

  it('CRM RegExp não gera NaN', () => {
    const r = computeAiProbabilityAdjustment({ crmProbability: /x/, dealHealthScore: 50 } as any);
    expect(Number.isFinite(r.probabilityAi)).toBe(true);
  });

  it('health RegExp não gera NaN', () => {
    const r = computeAiProbabilityAdjustment({ crmProbability: 50, dealHealthScore: /x/ } as any);
    expect(Number.isFinite(r.probabilityAi)).toBe(true);
  });

  it('CRM Promise não gera NaN', () => {
    const r = computeAiProbabilityAdjustment({ crmProbability: Promise.resolve(50), dealHealthScore: 50 } as any);
    expect(Number.isFinite(r.probabilityAi)).toBe(true);
  });
});
