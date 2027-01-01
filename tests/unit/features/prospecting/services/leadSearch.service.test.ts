import { describe, it, expect } from 'vitest';
import {
  buildApolloTitlesCacheKeyPart,
  buildCnpjCacheKey,
  cleanCacheKeyPart,
  cleanDomain,
  cleanDomainForCache,
  slugify,
  normalizeLinkedInUrl,
  isCnpjLookupIncomplete,
} from '../../../../../src/features/prospecting/outbound/server/services/leadSearch.service.js';

describe('leadSearch.service utils & cache keys', () => {
  describe('buildApolloTitlesCacheKeyPart', () => {
    it('preserves the empty legacy key for omitted and empty title lists', () => {
      expect(buildApolloTitlesCacheKeyPart()).toBe('');
      expect(buildApolloTitlesCacheKeyPart([])).toBe('');
    });

    it('uses a total, locale-independent order without changing the provider input', () => {
      const composed = 'Pr\u00e9sident';
      const decomposed = 'Pre\u0301sident';
      expect(composed).not.toBe(decomposed);
      expect(composed.localeCompare(decomposed, 'pt-BR')).toBe(0);

      const titles = Object.freeze([composed, 'Founder', decomposed, 'CEO']);
      const expected = `CEO,Founder,${decomposed},${composed}`;
      expect(buildApolloTitlesCacheKeyPart(titles)).toBe(expected);
      expect(buildApolloTitlesCacheKeyPart([...titles].reverse())).toBe(expected);
      expect(titles).toEqual([composed, 'Founder', decomposed, 'CEO']);
    });
  });

  describe('buildCnpjCacheKey', () => {
    it('returns cnpj key when valid 14+ digit CNPJ is provided', () => {
      expect(buildCnpjCacheKey({ name: 'Empresa X', cnpj: '11.222.333/0001-81' })).toBe(
        'cnpj:11222333000181',
      );
    });

    it('returns domain key when CNPJ is missing but domain is provided', () => {
      expect(buildCnpjCacheKey({ name: 'Empresa X', domain: 'EmpresaX.com.br' })).toBe(
        'cnpj:domain:empresax.com.br',
      );
    });

    it('returns name key when neither CNPJ nor domain is provided', () => {
      expect(buildCnpjCacheKey({ name: 'Empresa X' })).toBe('cnpj:name:empresa x');
    });
  });

  describe('cleanDomain & cleanDomainForCache', () => {
    it('cleans domain removing protocol, www and paths', () => {
      expect(cleanDomain('https://www.example.com/page')).toBe('example.com');
      expect(cleanDomain('')).toBe('');
    });

    it('cleans domain for cache in lowercase', () => {
      expect(cleanDomainForCache('HTTPS://WWW.EXAMPLE.COM/PAGE')).toBe('example.com');
      expect(cleanDomainForCache(undefined)).toBe('');
    });
  });

  describe('slugify & normalizeLinkedInUrl', () => {
    it('converts text to slug format', () => {
      expect(slugify('Empresa de Tecnologia & Inovação')).toBe('empresa-de-tecnologia-inovacao');
    });

    it('normalizes linkedin URLs correctly', () => {
      expect(normalizeLinkedInUrl('linkedin.com/in/john')).toBe('https://www.linkedin.com/in/john');
      expect(normalizeLinkedInUrl('http://linkedin.com/in/john')).toBe('https://www.linkedin.com/in/john');
      expect(normalizeLinkedInUrl('')).toBe('');
    });
  });

  describe('FIX-PROSPECCAO-47 chave de cache de rede copiada', () => {
    it('CNPJ com dígitos fullwidth casa a chave limpa, sem cair para domínio/nome', () => {
      expect(
        buildCnpjCacheKey({
          name: 'Empresa X',
          domain: 'empresax.com.br',
          cnpj: '１１.２２２.３３３/０００１-８１\u200b',
        }),
      ).toBe('cnpj:11222333000181');
    });

    it('domínio/nome fullwidth/invisível casam a chave limpa; só-invisível vale ausente', () => {
      expect(buildCnpjCacheKey({ name: 'Empresa X', domain: 'ｅｘａｍｐｌｅ．ｃｏｍ．ｂｒ\u200b' })).toBe(
        'cnpj:domain:example.com.br',
      );
      expect(buildCnpjCacheKey({ name: 'Ｅｍｐｒｅｓａ\ufeff Ｘ', domain: '\u200b\ufeff' })).toBe(
        'cnpj:name:empresa x',
      );
      expect(cleanDomainForCache('ｈｔｔｐｓ：／／ｗｗｗ．ｅｘａｍｐｌｅ．ｃｏｍ／ｐａｇｅ')).toBe(
        'example.com',
      );
      expect(cleanDomainForCache('\u200b\ufeff')).toBe('');
    });

    it('títulos copiados casam a forma limpa, sem duplicar nem manter só-invisível', () => {
      expect(buildApolloTitlesCacheKeyPart(['ＣＥＯ\u200b', 'Founder', 'CEO', '\u200b'])).toBe(
        'CEO,Founder',
      );
      expect(cleanCacheKeyPart('Ｄｉｒｅｔｏｒ\u200b Comercial')).toBe('Diretor Comercial');
      expect(cleanCacheKeyPart('\u200b\ufeff')).toBe('');
    });
  });

  describe('isCnpjLookupIncomplete', () => {
    it('detects incomplete CNPJ lookup when cnpj_raw is present but razao_social is missing', () => {
      expect(isCnpjLookupIncomplete({ cnpj_raw: '11222333000181' })).toBe(true);
      expect(isCnpjLookupIncomplete({ cnpj_raw: '11222333000181', razao_social: 'Empresa LTDA' })).toBe(false);
    });
  });
});
