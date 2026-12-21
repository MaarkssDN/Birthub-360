import { describe, expect, it } from 'vitest';
import { filterBySource } from '@/features/prospecting/domain/sourceFilter.js';

describe('filterBySource', () => {
  it('filtra caixa-insensível, ausente fora', () => {
    const list = [{ source: 'cnpjCatalog' }, { source: 'brasilApi' }, {}];
    expect(filterBySource(list, ['CNPJCATALOG'])).toEqual([{ source: 'cnpjCatalog' }]);
  });

  it('sem fonte no filtro = intacta', () => {
    const list = [{ source: 'brasilApi' }, {}];
    expect(filterBySource(list, [])).toEqual(list);
    expect(filterBySource(list, null)).toEqual(list);
  });
});
