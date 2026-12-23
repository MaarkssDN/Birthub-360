import { describe, expect, it } from 'vitest';
import { distinctUfs } from '@/features/prospecting/domain/distinctUfs.js';

describe('distinctUfs', () => {
  it('distintas ordenadas, inválida fora', () => {
    expect(
      distinctUfs([{ uf: 'SP' }, { uf: 'mg' }, { uf: 'sp' }, { uf: 'São Paulo' }, {}]),
    ).toEqual(['MG', 'SP']);
  });

  it('ordena múltiplas UFs com espaços/caixa variada', () => {
    expect(
      distinctUfs([{ uf: ' sp ' }, { uf: 'ba' }, { uf: 'RJ' }, { uf: 'ac' }, { uf: 'BA' }]),
    ).toEqual(['AC', 'BA', 'RJ', 'SP']);
  });

  it('lista vazia', () => {
    expect(distinctUfs([])).toEqual([]);
  });
});
