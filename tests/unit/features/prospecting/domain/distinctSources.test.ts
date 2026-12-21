import { describe, expect, it } from 'vitest';
import { distinctSources } from '@/features/prospecting/domain/distinctSources.js';

describe('distinctSources', () => {
  it('distintas ordenadas, vazia fora', () => {
    expect(
      distinctSources([
        { source: 'cnpjCatalog' },
        { source: 'brasilApi' },
        { source: ' cnpjCatalog ' },
        { source: '' },
        {},
      ]),
    ).toEqual(['brasilApi', 'cnpjCatalog']);
  });

  it('lista vazia', () => {
    expect(distinctSources([])).toEqual([]);
  });
});
