import { describe, expect, it } from 'vitest';
import { hotShare } from '@/features/prospecting/domain/hotShare.js';

describe('hotShare', () => {
  it('percentual sobre pontuados', () => {
    expect(
      hotShare([{ fitScoreEstimate: 90 }, { fitScoreEstimate: 50 }, { fitScoreEstimate: 80 }, {}]),
    ).toBe(66.7);
  });

  it('sem pontuado = null', () => {
    expect(hotShare([{}, { fitScoreEstimate: null }])).toBeNull();
    expect(hotShare([])).toBeNull();
  });
});
