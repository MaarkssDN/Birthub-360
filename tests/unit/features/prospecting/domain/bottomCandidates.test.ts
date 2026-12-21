import { describe, expect, it } from 'vitest';
import { bottomCandidates } from '@/features/prospecting/domain/bottomCandidates.js';

describe('bottomCandidates', () => {
  it('menores scores, sem score fora', () => {
    const list = [
      { name: 'A', fitScoreEstimate: 90 },
      { name: 'B', fitScoreEstimate: 10 },
      { name: 'C', fitScoreEstimate: 50 },
      { name: 'D' },
    ];
    expect(bottomCandidates(list, 2).map((c) => c.name)).toEqual(['B', 'C']);
  });

  it('limite zero ou inválido = vazio', () => {
    expect(bottomCandidates([{ fitScoreEstimate: 10 }], 0)).toEqual([]);
    expect(bottomCandidates([{ fitScoreEstimate: 10 }], Number.NaN)).toEqual([]);
  });
});
