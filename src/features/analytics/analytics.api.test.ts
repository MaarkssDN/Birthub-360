import { describe, expect, it } from 'vitest';
import { formatMonthLabel, PERIOD_OPTIONS } from './analytics.api.js';

describe('formatMonthLabel', () => {
  it('formata YYYY-MM para rótulo curto pt-BR', () => {
    expect(formatMonthLabel('2026-07')).toBe('jul/26');
    expect(formatMonthLabel('2026-01')).toBe('jan/26');
    expect(formatMonthLabel('2026-12')).toBe('dez/26');
  });

  it('entrada inválida volta como veio, sem inventar mês', () => {
    expect(formatMonthLabel('2026-13')).toBe('2026-13');
    expect(formatMonthLabel('2026-00')).toBe('2026-00');
    expect(formatMonthLabel('jul/26')).toBe('jul/26');
    expect(formatMonthLabel('')).toBe('');
  });
});

describe('PERIOD_OPTIONS', () => {
  it('períodos crescentes e sem duplicar', () => {
    expect([...PERIOD_OPTIONS]).toEqual([3, 6, 12, 24]);
  });
});
