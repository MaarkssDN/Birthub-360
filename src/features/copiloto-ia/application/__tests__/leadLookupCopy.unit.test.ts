import { describe, expect, it } from 'vitest';
import { cleanLeadLookupQuery, parseLeadLookupQuery } from '../leadLookup.js';

describe('parseLeadLookupQuery — artefato de cópia (FIX-LEADS-66)', () => {
  it('e-mail fullwidth colado classifica como e-mail na forma limpa', () => {
    expect(parseLeadLookupQuery('ｃｏｎｔａｔｏ＠ｅｍｐｒｅｓａ．ｃｏｍ．ｂｒ')).toEqual({
      type: 'email',
      value: 'contato@empresa.com.br',
    });
  });

  it('URL Bitrix com caminho/dígitos fullwidth extrai o id limpo', () => {
    expect(
      parseLeadLookupQuery('https://x.bitrix24.com.br／ｃｒｍ／ｌｅａｄ／ｄｅｔａｉｌｓ／４８２／'),
    ).toEqual({ type: 'bitrix', id: '482' });
  });

  it('invisível dentro de e-mail e de id cru sai antes de classificar', () => {
    expect(parseLeadLookupQuery('contato\u200b@empresa.com')).toEqual({
      type: 'email',
      value: 'contato@empresa.com',
    });
    expect(parseLeadLookupQuery('\ufeffcl\u200btest1234567890\u00ad')).toEqual({
      type: 'rawId',
      value: 'cltest1234567890',
    });
  });

  it('só-invisível vale ausente e entrada limpa segue idêntica', () => {
    expect(cleanLeadLookupQuery('\u200b\ufeff \u00ad')).toBe('');
    expect(parseLeadLookupQuery('\u200b\ufeff')).toEqual({ type: 'rawId', value: '' });
    expect(parseLeadLookupQuery('  contato@empresa.com  ')).toEqual({
      type: 'email',
      value: 'contato@empresa.com',
    });
  });
});
