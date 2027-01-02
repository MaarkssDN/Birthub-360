import { describe, expect, it } from 'vitest';
import { dedupeCandidates } from '../candidateDedup.js';

describe('dedupeCandidates', () => {
  it('descarta mesmo CNPJ e mesmo domínio com motivo', () => {
    const result = dedupeCandidates([
      { id: 1, cnpjs: ['11222333000181'], website: 'https://www.empresa.exemplo.test' },
      { id: 2, cnpjs: ['11222333000181'], website: 'https://outra.exemplo.test' },
      { id: 3, website: 'https://empresa.exemplo.test/contato' },
      { id: 4, website: 'https://nova.exemplo.test' },
    ]);
    expect(result.kept.map((c) => c.id)).toEqual([1, 4]);
    expect(result.dropped.map((d) => d.candidate.id)).toEqual([2, 3]);
  });

  it('sem chave forte nunca descarta', () => {
    const result = dedupeCandidates([{ id: 1 }, { id: 2 }]);
    expect(result.kept).toHaveLength(2);
  });
});
