import { describe, expect, it } from 'vitest';
import { scoreMedian } from '@/features/prospecting/domain/scoreMedian.js';

describe('scoreMedian', () => {
  it('mediana ímpar e par, ausência fora', () => {
    expect(scoreMedian([{ fitScoreEstimate: 90 }, { fitScoreEstimate: 10 }, { fitScoreEstimate: 50 }, {}])).toBe(50);
    expect(scoreMedian([{ fitScoreEstimate: 40 }, { fitScoreEstimate: 60 }])).toBe(50);
  });

  it('sem pontuado = null', () => {
    expect(scoreMedian([{}, { fitScoreEstimate: null }])).toBeNull();
  });
});
