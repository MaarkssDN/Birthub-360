import { describe, expect, it } from 'vitest';
import { buildCompanyKey, canonicalizeDomain, findDuplicate } from '../entityResolution.js';

/**
 * FIX-PROSPECCAO-19 (Squad H40) — só Base A sintética: canonicalizeDomain
 * não removia porta, ponto final de FQDN, fragmento nem userinfo/e-mail, e
 * aceitava chave sem ponto. O mesmo site gravado como
 * "https://www.empresa-sintetica.com.br:443/" ou "empresa-sintetica.com.br."
 * não casava com "empresa-sintetica.com.br" do cadastro, e a empresa já na
 * base era re-prospectada (custo de provider) na exclusão pré-CNPJ.
 */
describe('canonicalizeDomain (FIX-PROSPECCAO-19)', () => {
  it('normaliza protocolo, www, porta, ponto final, caminho, query e fragmento', () => {
    expect(canonicalizeDomain('https://www.Empresa-Sintetica.com.br:443/contato?x=1#topo')).toBe(
      'empresa-sintetica.com.br',
    );
    expect(canonicalizeDomain('empresa-sintetica.com.br.')).toBe('empresa-sintetica.com.br');
    expect(canonicalizeDomain('http://empresa-sintetica.com.br:8080')).toBe(
      'empresa-sintetica.com.br',
    );
    expect(canonicalizeDomain('empresa-sintetica.com.br#contato')).toBe('empresa-sintetica.com.br');
  });

  it('extrai o domínio de e-mail/userinfo colado no campo domínio', () => {
    expect(canonicalizeDomain('contato@empresa-sintetica.com.br')).toBe('empresa-sintetica.com.br');
    expect(canonicalizeDomain('https://usuario@www.empresa-sintetica.com.br/')).toBe(
      'empresa-sintetica.com.br',
    );
  });

  it('sem domínio plausível devolve undefined em vez de chave inventada', () => {
    expect(canonicalizeDomain('empresa-sintetica')).toBeUndefined();
    expect(canonicalizeDomain('192.168.0.1')).toBeUndefined();
    expect(canonicalizeDomain('-empresa.com.br')).toBeUndefined();
    expect(canonicalizeDomain('empresa..com.br')).toBeUndefined();
    expect(canonicalizeDomain('')).toBeUndefined();
    expect(canonicalizeDomain(undefined)).toBeUndefined();
  });

  it('duplicata que só difere por porta/ponto final casa por domínio', () => {
    const existing = [
      {
        key: buildCompanyKey({ domain: 'empresa-sintetica.com.br', name: 'Empresa Sintetica' }),
        entry: { id: 'lead-sintetico-1' },
      },
    ];
    const candidate = buildCompanyKey({
      domain: 'https://www.empresa-sintetica.com.br:443/',
      name: 'Empresa Sintetica Filial',
    });
    expect(findDuplicate(candidate, existing)).toEqual({
      entry: { id: 'lead-sintetico-1' },
      matchedBy: 'domain',
    });
  });
});
