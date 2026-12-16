import { describe, expect, it } from 'vitest';
import { filterByCnae } from '@/features/prospecting/domain/cnaeFilter.js';

describe('filterByCnae', () => {
  it('exato e prefixo de divisão', () => {
    const list = [{ cnae: '4930-2/02' }, { cnae: '5211-7/99' }, { cnae: '6201-5/01' }, {}];
    expect(filterByCnae(list, ['4930202'])).toEqual([{ cnae: '4930-2/02' }]);
    expect(filterByCnae(list, ['52'])).toEqual([{ cnae: '5211-7/99' }]);
  });

  it('sem CNAE válido no filtro = sem filtro', () => {
    const list = [{ cnae: '4930202' }, {}];
    expect(filterByCnae(list, [])).toEqual(list);
    expect(filterByCnae(list, ['abc'])).toEqual(list);
  });
});
