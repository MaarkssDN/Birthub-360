import { describe, expect, it } from 'vitest';
import { filterByCity } from '@/features/prospecting/domain/cityFilter.js';

describe('filterByCity', () => {
  it('filtra sem acento/caixa, ausente fora', () => {
    const list = [{ city: 'Ribeirão Preto' }, { city: 'Campinas' }, {}];
    expect(filterByCity(list, ['ribeirao preto'])).toEqual([{ city: 'Ribeirão Preto' }]);
  });

  it('sem cidade no filtro = intacta', () => {
    const list = [{ city: 'Campinas' }, {}];
    expect(filterByCity(list, [])).toEqual(list);
    expect(filterByCity(list, null)).toEqual(list);
  });
});
