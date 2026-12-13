import { describe, expect, it } from 'vitest';
import { summarizeCnaes } from '@/features/prospecting/domain/cnaeSummary.js';

describe('summarizeCnaes', () => {
  it('conta por CNAE, inválido desconhecido', () => {
    expect(
      summarizeCnaes([{ cnae: '6201501' }, { cnae: '6201-5/01' }, { cnae: '4751201' }, {}]),
    ).toEqual([
      { cnae: '6201501', count: 2 },
      { cnae: '4751201', count: 1 },
      { cnae: 'desconhecido', count: 1 },
    ]);
  });

  it('lista vazia', () => {
    expect(summarizeCnaes([])).toEqual([]);
  });
});
