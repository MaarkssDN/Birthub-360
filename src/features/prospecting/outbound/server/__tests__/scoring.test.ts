import { describe, expect, it } from 'vitest';
import type { Signal } from '../scoring.js';
import { computeIntentScore, computeLeadScores, resolveScoringWeights } from '../scoring.js';

/**
 * FIX-PROSPECCAO-16 (Squad H40) — dado sintético: sinal com
 * confidence/commercialRelevance não-finitos (NaN/Infinity) gerava Intent
 * Score NaN (clamp01(NaN) é NaN) e contaminava o Final Score, em vez do
 * null honesto. Peso de override NaN/negativo tinha o mesmo efeito.
 */
const NOW = new Date('2026-12-17T12:00:00.000Z');

function signal(overrides: Partial<Signal> = {}): Signal {
  return {
    type: 'nova_operacao',
    observedAt: '2026-12-01T00:00:00.000Z',
    source: 'sintetico',
    evidence: ['evidência sintética'],
    confidence: 0.8,
    commercialRelevance: 0.5,
    ...overrides,
  };
}

describe('computeIntentScore — confiança/relevância inválida', () => {
  it.each([
    ['confidence NaN', { confidence: Number.NaN }],
    ['commercialRelevance NaN', { commercialRelevance: Number.NaN }],
    ['confidence Infinity', { confidence: Number.POSITIVE_INFINITY }],
    ['commercialRelevance -Infinity', { commercialRelevance: Number.NEGATIVE_INFINITY }],
  ])('sinal único com %s não gera score NaN: null honesto', (_label, overrides) => {
    const result = computeIntentScore([signal(overrides)], NOW);
    expect(result.score).toBeNull();
    expect(result.confidence).toBe(0);
    expect(result.signalsUsed).toEqual([]);
    expect(result.signalsAvailable).toBe(false);
    expect(result.reasons.join(' ')).toContain('inválida');
  });

  it('sinal inválido ao lado de válido é excluído e declarado, sem contaminar', () => {
    const result = computeIntentScore([signal(), signal({ confidence: Number.NaN })], NOW);
    expect(result.score).toBe(40); // 0.8 * 0.5 noisy-OR de um sinal
    expect(Number.isFinite(result.confidence)).toBe(true);
    expect(result.signalsUsed).toHaveLength(1);
    expect(result.reasons.join(' ')).toContain(
      'excluído(s) do cálculo por confiança/relevância inválida',
    );
  });

  it('Final Score não vira NaN com sinal inválido', () => {
    const result = computeLeadScores({
      requirementEvaluations: [],
      evidences: [],
      signals: [signal({ commercialRelevance: Number.NaN })],
    });
    expect(result.intent.score).toBeNull();
    expect(result.final === null || Number.isFinite(result.final)).toBe(true);
  });
});

describe('resolveScoringWeights — override inválido', () => {
  it.each([
    ['NaN', Number.NaN],
    ['Infinity', Number.POSITIVE_INFINITY],
    ['negativo', -1],
  ])('peso fit %s cai para o base e normaliza finito', (_label, fit) => {
    const weights = resolveScoringWeights(undefined, { fit });
    expect(Number.isFinite(weights.fit)).toBe(true);
    expect(weights.fit).toBeGreaterThan(0);
    expect(weights.fit + weights.intent + weights.dataQuality).toBeCloseTo(1);
  });

  it('override válido continua respeitado', () => {
    const weights = resolveScoringWeights(undefined, { fit: 1, intent: 0, dataQuality: 0 });
    expect(weights).toEqual({ fit: 1, intent: 0, dataQuality: 0 });
  });
});
