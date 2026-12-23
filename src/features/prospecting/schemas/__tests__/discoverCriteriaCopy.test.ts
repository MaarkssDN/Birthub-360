import { describe, expect, it } from 'vitest';
import { discoverCriteriaSchema } from '../discoverCriteria.schema.js';

const INVISIBLE = '\u200b\ufeff\u00ad';

describe('discoverCriteriaSchema — artefato de cópia', () => {
  it('aceita enum/booleano/numéricos/CNAE/faixa em variante fullwidth', () => {
    const parsed = discoverCriteriaSchema.parse({
      modoPesquisa: 'ｃｏｍｐｌｅｔｏ',
      autorizarPagos: 'ｆａｌｓｅ',
      apenasCapitalAberto: 'ｔｒｕｅ',
      quantidade: '１５',
      pagina: '２',
      faturamentoMin: '１.０００,５０',
      anoFundacaoMin: '２００１',
      segmentoDetalhes: { cnaePrincipal: '６２０１５０１', cnaesSecundarios: ['６２０２３００'] },
      apolloFiltros: { funcionariosFaixas: ['１１，５０'], financiamentoTotalMin: '５０００' },
      personas: [{ limite: '３' }],
      icpPesos: { ｓｅｔｏｒ: '４０' },
    });
    expect(parsed.modoPesquisa).toBe('completo');
    expect(parsed.autorizarPagos).toBe(false);
    expect(parsed.apenasCapitalAberto).toBe(true);
    expect(parsed.quantidade).toBe(15);
    expect(parsed.pagina).toBe(2);
    expect(parsed.faturamentoMin).toBe(1000.5);
    expect(parsed.anoFundacaoMin).toBe(2001);
    expect(parsed.segmentoDetalhes?.cnaePrincipal).toBe('6201501');
    expect(parsed.apolloFiltros?.funcionariosFaixas).toEqual(['11,50']);
    expect(parsed.personas?.[0]?.limite).toBe(3);
    expect(parsed.icpPesos).toEqual({ setor: 40 });
  });

  it('limpa texto/listas e deduplica nas duas grafias', () => {
    const parsed = discoverCriteriaSchema.parse({
      segmento: 'ｌｏｇｉｓｔｉｃａ',
      estado: `S${INVISIBLE}P`,
      decisorCargos: ['ｄｉｒｅｔｏｒ', 'diretor', INVISIBLE],
      excludeNames: ['Ａｃｍｅ', 'Acme'],
    });
    expect(parsed.segmento).toBe('logistica');
    expect(parsed.estado).toBe('SP');
    expect(parsed.decisorCargos).toEqual(['diretor']);
    expect(parsed.excludeNames).toEqual(['Acme']);
  });

  it('só-invisível vale ausente em opcional e não vira filtro fantasma', () => {
    const parsed = discoverCriteriaSchema.parse({
      segmento: INVISIBLE,
      cidade: INVISIBLE,
      palavrasChave: INVISIBLE,
    });
    expect(parsed.segmento).toBe('');
    expect(parsed.cidade).toBeUndefined();
    expect(parsed.palavrasChave).toBeUndefined();
  });

  it('inválido/fora da faixa segue rejeitado, sem default inventado', () => {
    expect(discoverCriteriaSchema.safeParse({ quantidade: INVISIBLE }).success).toBe(false);
    expect(discoverCriteriaSchema.safeParse({ quantidade: '２１' }).success).toBe(false);
    expect(discoverCriteriaSchema.safeParse({ modoPesquisa: 'ｒａｐｉｄｏ' }).success).toBe(false);
    expect(discoverCriteriaSchema.safeParse({ autorizarPagos: 'ｓｉｍ' }).success).toBe(false);
    expect(
      discoverCriteriaSchema.safeParse({ segmentoDetalhes: { cnaePrincipal: '１２３' } }).success,
    ).toBe(false);
  });
});
