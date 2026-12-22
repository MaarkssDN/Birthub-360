import { describe, expect, it } from 'vitest';
import { searchCandidatesByName } from '@/features/prospecting/domain/searchCandidates.js';

describe('searchCandidatesByName', () => {
  it('casa sem acento/caixa', () => {
    const list = [{ name: 'Sintética Logística LTDA' }, { name: 'Outra Empresa' }, {}];
    expect(searchCandidatesByName(list, 'logistica')).toEqual([
      { name: 'Sintética Logística LTDA' },
    ]);
  });

  it('normaliza espaços múltiplos, cedilha e acentos pt-BR', () => {
    const list = [
      { name: 'João   da Conceição Comércio' },
      { name: 'Ação & Soluções' },
      { name: null },
    ];
    expect(searchCandidatesByName(list, '  joao da   conceicao  ')).toEqual([
      { name: 'João   da Conceição Comércio' },
    ]);
    expect(searchCandidatesByName(list, 'ACAO & SOLUCOES')).toEqual([{ name: 'Ação & Soluções' }]);
  });

  it('termo vazio devolve intacta sem mutar referência', () => {
    const list = [{ name: 'A' }, {}];
    const result = searchCandidatesByName(list, '  ');
    expect(result).toEqual(list);
    expect(result).not.toBe(list);
    expect(searchCandidatesByName(list, null)).toEqual(list);
  });
});
