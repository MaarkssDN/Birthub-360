import { describe, expect, it } from 'vitest';
import { searchCandidatesByName } from '@/features/prospecting/domain/searchCandidates.js';

describe('searchCandidatesByName', () => {
  it('casa sem acento/caixa', () => {
    const list = [{ name: 'Sintética Logística LTDA' }, { name: 'Outra Empresa' }, {}];
    expect(searchCandidatesByName(list, 'logistica')).toEqual([{ name: 'Sintética Logística LTDA' }]);
  });

  it('termo vazio devolve intacta', () => {
    const list = [{ name: 'A' }, {}];
    expect(searchCandidatesByName(list, '  ')).toEqual(list);
    expect(searchCandidatesByName(list, null)).toEqual(list);
  });
});
