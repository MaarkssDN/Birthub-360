import { describe, expect, it } from 'vitest';

import { findCompanyDomain, normalizeCompanyDomain } from '../domain.js';

describe('prospecting domain helpers', () => {
  it('extrai o domínio de uma URL completa', () => {
    expect(normalizeCompanyDomain('https://www.rodonaves.com.br/contato')).toBe('rodonaves.com.br');
  });

  it('aceita um domínio informado sem protocolo', () => {
    expect(normalizeCompanyDomain('empresa.com.br')).toBe('empresa.com.br');
  });

  it('prioriza o website do candidato e mantém compatibilidade com o rationale', () => {
    expect(
      findCompanyDomain(
        'https://www.empresa.com.br',
        'Encontrado via Apollo — domínio: legado.com.br',
      ),
    ).toBe('empresa.com.br');
    expect(findCompanyDomain(null, 'Encontrado via Apollo — dominio: legado.com.br')).toBe(
      'legado.com.br',
    );
  });

  it('rejeita entradas que não são domínios públicos válidos', () => {
    expect(normalizeCompanyDomain('localhost')).toBe('');
    expect(normalizeCompanyDomain('https://usuario:senha@empresa.com.br')).toBe('');
    expect(normalizeCompanyDomain('texto sem dominio')).toBe('');
  });

  it('FIX-PROSPECCAO-41: site copiado fullwidth/invisível casa o domínio limpo', () => {
    // Cópia de PDF/planilha/página: esquema e host em largura total ou com
    // zero-width — o parse cru rejeitava e exclusão/enriquecimento perdiam
    // o domínio (fallback só por nome / sem domínio).
    expect(
      normalizeCompanyDomain('ｈｔｔｐｓ：／／ｗｗｗ．ｅｍｐｒｅｓａ．ｃｏｍ．ｂｒ/contato'),
    ).toBe('empresa.com.br');
    expect(normalizeCompanyDomain('https：//www.empresa\u200B.com.br')).toBe('empresa.com.br');
    expect(normalizeCompanyDomain('www.empresa\uFEFF.com.br')).toBe('empresa.com.br');
    // Fallback do rationale também copiado: rótulo e domínio fullwidth/invisível.
    expect(
      findCompanyDomain(null, 'Encontrado via Apollo — ｄｏｍíｎｉｏ： ｌｅｇａｄｏ．ｃｏｍ．ｂｒ'),
    ).toBe('legado.com.br');
    expect(findCompanyDomain(null, 'domínio: legado\u200B.com.br')).toBe('legado.com.br');
    // Só-invisível vale como ausente e credencial fullwidth segue rejeitada.
    expect(normalizeCompanyDomain('\u200B\uFEFF')).toBe('');
    expect(normalizeCompanyDomain('ｈｔｔｐｓ：／／usuario：senha＠empresa.com.br')).toBe('');
  });

  it('rejeita IP literal, TLD inválido e sufixo não público como domínio da empresa', () => {
    expect(normalizeCompanyDomain('192.168.0.1')).toBe('');
    expect(normalizeCompanyDomain('https://10.0.0.5/admin')).toBe('');
    expect(normalizeCompanyDomain('empresa.c')).toBe('');
    expect(normalizeCompanyDomain('empresa.bar123')).toBe('');
    expect(normalizeCompanyDomain('empresa.local')).toBe('');
    expect(normalizeCompanyDomain('intranet.empresa.internal')).toBe('');
    expect(findCompanyDomain('192.168.0.1', 'domínio: legado.com.br')).toBe('legado.com.br');
    // Domínio público com subdomínio e punycode segue aceito.
    expect(normalizeCompanyDomain('sub.empresa.co.uk')).toBe('sub.empresa.co.uk');
    expect(normalizeCompanyDomain('xn--nxasmq6b.example')).toBe('');
    expect(normalizeCompanyDomain('empresa.xn--p1ai')).toBe('empresa.xn--p1ai');
  });
});
