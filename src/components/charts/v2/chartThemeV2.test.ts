import { describe, expect, it } from 'vitest';
import {
  CHART_V2_CRITICAL,
  CHART_V2_POSITIVE,
  CHART_V2_PRIMARY,
  CHART_V2_SECONDARY,
  CHART_V2_WARNING,
  INK_V2,
  REFERENCE_V2,
  SERIES_V2,
  tooltipStyleV2,
} from './chartThemeV2.js';

// O tema v2 ainda não tem consumidor (A2 aguardando decisão adotar/remover);
// estes testes travam o contrato para a adoção futura não partir de token quebrado.
describe('chartThemeV2', () => {
  it('série categórica tem 5 slots distintos e definidos', () => {
    expect(SERIES_V2).toHaveLength(5);
    expect(new Set(SERIES_V2).size).toBe(5);
    for (const color of SERIES_V2) {
      expect(typeof color).toBe('string');
      expect(color.length).toBeGreaterThan(0);
    }
  });

  it('slots nomeados correspondem à ordem da série', () => {
    expect(SERIES_V2).toEqual([
      CHART_V2_PRIMARY,
      CHART_V2_SECONDARY,
      CHART_V2_POSITIVE,
      CHART_V2_WARNING,
      CHART_V2_CRITICAL,
    ]);
  });

  it('chrome INK_V2 tem campos definidos', () => {
    for (const value of Object.values(INK_V2)) {
      expect(typeof value).toBe('string');
      expect(value.length).toBeGreaterThan(0);
    }
  });

  it('cores nomeadas são hex de 6 dígitos', () => {
    for (const color of [CHART_V2_PRIMARY, CHART_V2_SECONDARY, CHART_V2_POSITIVE, CHART_V2_WARNING, CHART_V2_CRITICAL]) {
      expect(color).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });

  it('tooltip v2 tem raio e fonte definidos', () => {
    expect(tooltipStyleV2.borderRadius).toBe(12);
    expect(tooltipStyleV2.fontSize).toBe(12);
  });

  it('tooltip usa o chrome INK_V2 e referência é rgba translúcida', () => {
    expect(tooltipStyleV2.backgroundColor).toBe(INK_V2.tooltipBg);
    expect(tooltipStyleV2.border).toContain(INK_V2.tooltipBorder);
    expect(REFERENCE_V2).toMatch(/^rgba\(\d+, \d+, \d+, 0\.\d+\)$/);
  });
});
