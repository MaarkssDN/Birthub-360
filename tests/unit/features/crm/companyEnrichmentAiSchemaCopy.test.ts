import { describe, expect, it } from 'vitest';
import { CompanySchema } from '../../../../src/lib/ai/schemas/company.schema.js';
import { EnrichmentSchema } from '../../../../src/lib/ai/schemas/enrichment.schema.js';

describe('CompanySchema/EnrichmentSchema (extração IA) — artefato de cópia', () => {
  it('empresa: normaliza razão/CNPJ/URL/enum/endereço fullwidth e invisível, lista limpa', () => {
    const parsed = CompanySchema.parse({
      razaoSocial: 'Ａｃｍｅ\u200b ＬＴＤＡ',
      cnpj: '１２．３４５．６７８／０００１－９０',
      website: 'ｈｔｔｐｓ：／／ａｃｍｅ．ｃｏｍ',
      tamanho: '５１－２００',
      endereco: { cidade: 'Ｓãｏ\ufeff Paulo', cep: '０１３１０－１００' },
      tecnologias: ['Ｒｅａｃｔ', '\u200b\ufeff', 'Node\u00ad'],
    });
    expect(parsed.razaoSocial).toBe('Acme LTDA');
    expect(parsed.cnpj).toBe('12.345.678/0001-90');
    expect(parsed.website).toBe('https://acme.com');
    expect(parsed.tamanho).toBe('51-200');
    expect(parsed.endereco?.cidade).toBe('São Paulo');
    expect(parsed.endereco?.cep).toBe('01310-100');
    expect(parsed.tecnologias).toEqual(['React', 'Node']);
  });

  it('empresa: razão só-invisível reprova; opcional só-invisível vale ausente, URL vazia segue aceita', () => {
    expect(
      CompanySchema.safeParse({ razaoSocial: '\u200b\ufeff\u00ad' }).success,
    ).toBe(false);
    const parsed = CompanySchema.parse({
      razaoSocial: 'Acme',
      setor: '\u200b\ufeff',
      website: '',
      linkedin: '\u200b',
    });
    expect(parsed.setor).toBeUndefined();
    expect(parsed.website).toBe('');
    expect(parsed.linkedin).toBe('');
  });

  it('enriquecimento: normaliza ids/score textual/URLs/enum/listas em variante', () => {
    const parsed = EnrichmentSchema.parse({
      leadId: 'ｌｅａｄ－１２３',
      fonte: 'ＬｉｎｋｅｄＩｎ\u200b',
      score: '８５，５',
      dados: {
        website: 'ｈｔｔｐｓ：／／ａｃｍｅ．ｃｏｍ',
        tecnologia: ['Ｒｅａｃｔ', '\u200b'],
        localizacao: { cidade: 'Ｓãｏ\ufeff Paulo', estado: 'ＳＰ' },
        setor: '\u200b',
      },
      metadados: {
        confiabilidade: 'ａｌｔａ',
        fonteDados: ['ＣＮＰＪ', '\ufeff'],
      },
    });
    expect(parsed.leadId).toBe('lead-123');
    expect(parsed.fonte).toBe('LinkedIn');
    expect(parsed.score).toBe(85.5);
    expect(parsed.dados.website).toBe('https://acme.com');
    expect(parsed.dados.tecnologia).toEqual(['React']);
    expect(parsed.dados.localizacao?.cidade).toBe('São Paulo');
    expect(parsed.dados.localizacao?.estado).toBe('SP');
    expect(parsed.dados.setor).toBeUndefined();
    expect(parsed.metadados?.confiabilidade).toBe('alta');
    expect(parsed.metadados?.fonteDados).toEqual(['CNPJ']);
  });

  it('inválido real segue rejeitado sem inventar valor', () => {
    expect(
      CompanySchema.safeParse({ razaoSocial: 'Acme', tamanho: 'milhares' })
        .success,
    ).toBe(false);
    expect(
      CompanySchema.safeParse({ razaoSocial: 'Acme', website: 'nao-e-url' })
        .success,
    ).toBe(false);
    expect(
      EnrichmentSchema.safeParse({
        score: '２００',
        dados: {},
      }).success,
    ).toBe(false);
    expect(
      EnrichmentSchema.safeParse({
        score: 'abc',
        dados: {},
      }).success,
    ).toBe(false);
    expect(
      EnrichmentSchema.safeParse({
        dados: {},
        metadados: { confiabilidade: 'altissima' },
      }).success,
    ).toBe(false);
  });
});
