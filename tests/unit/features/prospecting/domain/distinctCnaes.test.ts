import { describe, expect, it } from 'vitest';
import { distinctCnaes } from '@/features/prospecting/domain/distinctCnaes.js';

describe('distinctCnaes', () => {
  it('distintos de 7 dígitos ordenados, inválido fora', () => {
    expect(
      distinctCnaes([
        { cnae: '6201-5/01' },
        { cnae: '6201501' },
        { cnae: '4751-2/01' },
        { cnae: '123' },
        {},
      ]),
    ).toEqual(['4751201', '6201501']);
  });

  it('ordena múltiplos CNAEs de forma determinística e sem duplicatas', () => {
    expect(
      distinctCnaes([
        { cnae: '9999-9/99' },
        { cnae: '0111-3/01' },
        { cnae: '4751-2/01' },
        { cnae: '0111301' },
      ]),
    ).toEqual(['0111301', '4751201', '9999999']);
  });

  it('lista vazia', () => {
    expect(distinctCnaes([])).toEqual([]);
  });
});
