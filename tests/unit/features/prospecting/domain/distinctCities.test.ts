import { describe, expect, it } from 'vitest';
import { distinctCities } from '@/features/prospecting/domain/distinctCities.js';

describe('distinctCities', () => {
  it('distintas sem acento/caixa, ordenadas', () => {
    expect(
      distinctCities([
        { city: 'Ribeirão Preto' },
        { city: 'ribeirao preto' },
        { city: 'Campinas' },
        {},
      ]),
    ).toEqual(['Campinas', 'Ribeirão Preto']);
  });

  it('lista vazia', () => {
    expect(distinctCities([])).toEqual([]);
  });
});
