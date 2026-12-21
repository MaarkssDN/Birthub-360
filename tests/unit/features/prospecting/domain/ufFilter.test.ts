import { describe, expect, it } from 'vitest';
import { filterByUf } from '@/features/prospecting/domain/ufFilter.js';

describe('filterByUf', () => {
  it('filtra por UF sem caixa, ausente fora', () => {
    const list = [{ uf: 'SP' }, { uf: 'mg' }, { uf: 'RJ' }, {}];
    expect(filterByUf(list, ['sp', 'MG'])).toEqual([{ uf: 'SP' }, { uf: 'mg' }]);
  });

  it('sem UF válida = sem filtro', () => {
    const list = [{ uf: 'SP' }, {}];
    expect(filterByUf(list, [])).toEqual(list);
    expect(filterByUf(list, ['São Paulo'])).toEqual(list);
    expect(filterByUf(list, null)).toEqual(list);
  });
});
