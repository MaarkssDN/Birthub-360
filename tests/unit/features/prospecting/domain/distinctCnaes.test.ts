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

  it('lista vazia', () => {
    expect(distinctCnaes([])).toEqual([]);
  });
});
