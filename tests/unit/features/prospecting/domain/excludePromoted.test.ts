import { describe, expect, it } from 'vitest';
import { excludePromoted } from '@/features/prospecting/domain/excludePromoted.js';

describe('excludePromoted', () => {
  it('remove promovido por CNPJ, mantém sem CNPJ', () => {
    const list = [
      { cnpj: '11.222.333/0001-81' },
      { cnpj: '44555666000199' },
      {},
    ];
    expect(excludePromoted(list, ['11222333000181'])).toEqual([
      { cnpj: '44555666000199' },
      {},
    ]);
  });

  it('conjunto vazio/inválido = intacta', () => {
    const list = [{ cnpj: '11222333000181' }];
    expect(excludePromoted(list, [])).toEqual(list);
    expect(excludePromoted(list, ['123'])).toEqual(list);
  });
});
