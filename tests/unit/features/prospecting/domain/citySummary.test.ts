import { describe, expect, it } from 'vitest';
import { summarizeByCity } from '@/features/prospecting/domain/citySummary.js';

describe('summarizeByCity', () => {
  it('agrupa sem acento/caixa e fecha total', () => {
    const summary = summarizeByCity([
      { city: 'Ribeirão Preto' },
      { city: 'ribeirao preto' },
      { city: 'Campinas' },
      {},
    ]);
    expect(summary[0]).toEqual({ city: 'Ribeirão Preto', count: 2 });
    expect(summary.reduce((sum, item) => sum + item.count, 0)).toBe(4);
  });

  it('lista vazia = resumo vazio', () => {
    expect(summarizeByCity([])).toEqual([]);
  });
});
