import { describe, expect, it } from 'vitest';
import { sortCandidatesByName } from '@/features/prospecting/domain/sortByName.js';

describe('sortCandidatesByName', () => {
  it('ordena sem acento/caixa, sem nome no fim, sem mutar', () => {
    const list = [{ name: 'Zeta' }, {}, { name: 'álfa' }, { name: 'Beta' }];
    const sorted = sortCandidatesByName(list);
    expect(sorted.map((c) => c.name ?? null)).toEqual(['álfa', 'Beta', 'Zeta', null]);
    expect(list[0].name).toBe('Zeta');
  });

  it('preserva ordem relativa em empates normalizados e mantém múltiplos sem nome no fim', () => {
    const list = [
      { id: 1, name: '' },
      { id: 2, name: 'Águia' },
      { id: 3, name: 'aguia' },
      { id: 4, name: null },
      { id: 5, name: '  ' },
    ];
    const sorted = sortCandidatesByName(list);
    expect(sorted.map((c) => c.id)).toEqual([2, 3, 1, 4, 5]);
  });

  it('lista vazia', () => {
    expect(sortCandidatesByName([])).toEqual([]);
  });
});
