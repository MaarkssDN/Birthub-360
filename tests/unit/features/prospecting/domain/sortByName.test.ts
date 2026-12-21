import { describe, expect, it } from 'vitest';
import { sortCandidatesByName } from '@/features/prospecting/domain/sortByName.js';

describe('sortCandidatesByName', () => {
  it('ordena sem acento/caixa, sem nome no fim, sem mutar', () => {
    const list = [{ name: 'Zeta' }, {}, { name: 'álfa' }, { name: 'Beta' }];
    const sorted = sortCandidatesByName(list);
    expect(sorted.map((c) => c.name ?? null)).toEqual(['álfa', 'Beta', 'Zeta', null]);
    expect(list[0].name).toBe('Zeta');
  });

  it('lista vazia', () => {
    expect(sortCandidatesByName([])).toEqual([]);
  });
});
