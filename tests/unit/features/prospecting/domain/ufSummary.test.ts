import { describe, expect, it } from 'vitest';
import { summarizeByUf } from '@/features/prospecting/domain/ufSummary.js';

describe('summarizeByUf', () => {
  it('conta por UF, inválida vira desconhecida, total fecha', () => {
    const summary = summarizeByUf([
      { uf: 'SP' },
      { uf: 'sp' },
      { uf: 'MG' },
      { uf: 'São Paulo' },
      {},
    ]);
    expect(summary).toEqual([
      { uf: 'desconhecida', count: 2 },
      { uf: 'SP', count: 2 },
      { uf: 'MG', count: 1 },
    ]);
    expect(summary.reduce((sum, item) => sum + item.count, 0)).toBe(5);
  });

  it('lista vazia = resumo vazio', () => {
    expect(summarizeByUf([])).toEqual([]);
  });
});
