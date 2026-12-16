import { describe, expect, it } from 'vitest';
import { scoreRange } from '@/features/prospecting/domain/scoreRange.js';

describe('scoreRange', () => {
  it('max menos min entre pontuados', () => {
    expect(
      scoreRange([{ fitScoreEstimate: 90 }, { fitScoreEstimate: 10 }, { fitScoreEstimate: 50 }, {}]),
    ).toBe(80);
  });

  it('menos de dois pontuados = null', () => {
    expect(scoreRange([{ fitScoreEstimate: 90 }, {}])).toBeNull();
    expect(scoreRange([])).toBeNull();
  });
});
