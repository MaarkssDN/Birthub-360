import { describe, expect, it } from 'vitest';
import { summarizeBands } from '@/features/prospecting/domain/bandSummary.js';

describe('summarizeBands', () => {
  it('conta faixas e fecha total', () => {
    const summary = summarizeBands([
      { fitScoreEstimate: 90 },
      { fitScoreEstimate: 75 },
      { fitScoreEstimate: 50 },
      { fitScoreEstimate: 10 },
      {},
      { fitScoreEstimate: Number.NaN },
    ]);
    expect(summary).toEqual({ quente: 2, morno: 1, frio: 1, semScore: 2, total: 6 });
  });

  it('lista vazia', () => {
    expect(summarizeBands([])).toEqual({ quente: 0, morno: 0, frio: 0, semScore: 0, total: 0 });
  });
});
