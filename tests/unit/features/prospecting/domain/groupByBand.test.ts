import { describe, expect, it } from 'vitest';
import { groupByBand } from '@/features/prospecting/domain/groupByBand.js';

describe('groupByBand', () => {
  it('agrupa preservando ordem, ninguém some', () => {
    const groups = groupByBand([
      { name: 'A', fitScoreEstimate: 90 },
      { name: 'B', fitScoreEstimate: 50 },
      { name: 'C', fitScoreEstimate: 10 },
      { name: 'D' },
      { name: 'E', fitScoreEstimate: 80 },
    ]);
    expect(groups.quente.map((c) => c.name)).toEqual(['A', 'E']);
    expect(groups.morno.map((c) => c.name)).toEqual(['B']);
    expect(groups.frio.map((c) => c.name)).toEqual(['C']);
    expect(groups.semScore.map((c) => c.name)).toEqual(['D']);
  });

  it('lista vazia', () => {
    expect(groupByBand([])).toEqual({ quente: [], morno: [], frio: [], semScore: [] });
  });
});
