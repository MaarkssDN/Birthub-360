import { describe, expect, it } from 'vitest';
import { filterByMinScore } from '@/features/prospecting/domain/minScoreFilter.js';

describe('filterByMinScore', () => {
  it('com mínimo, sem score fica fora', () => {
    const list = [{ fitScoreEstimate: 80 }, { fitScoreEstimate: 40 }, {}, { fitScoreEstimate: null }];
    expect(filterByMinScore(list, 75)).toEqual([{ fitScoreEstimate: 80 }]);
  });

  it('sem mínimo devolve intacta sem mutar', () => {
    const list = [{ fitScoreEstimate: 10 }, {}];
    const result = filterByMinScore(list, null);
    expect(result).toEqual(list);
    expect(result).not.toBe(list);
  });
});
