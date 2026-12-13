import { describe, expect, it } from 'vitest';
import { markDuplicates } from '@/features/prospecting/domain/markDuplicates.js';

describe('markDuplicates', () => {
  it('primeira não, repetição sim, ninguém some', () => {
    const marked = markDuplicates([
      { cnpj: '11222333000181' },
      { cnpj: '11.222.333/0001-81' },
      { cnpj: '44555666000199' },
      {},
      {},
    ]);
    expect(marked.map((item) => item.isDuplicate)).toEqual([false, true, false, false, false]);
    expect(marked).toHaveLength(5);
  });

  it('lista vazia', () => {
    expect(markDuplicates([])).toEqual([]);
  });
});
