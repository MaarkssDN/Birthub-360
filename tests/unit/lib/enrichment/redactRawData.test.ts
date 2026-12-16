import { describe, it, expect } from 'vitest';
import { redactEnrichmentRawData } from '@/lib/enrichment/redactRawData';

describe('redactEnrichmentRawData (58 ELISA, 4ª frente)', () => {
  it('QSA/e-mails/telefones viram contagem; dado cadastral da empresa permanece', () => {
    const out = redactEnrichmentRawData({
      razao_social: 'EMPRESA LTDA',
      cnae_fiscal: 6201501,
      qsa: [{ nome_socio: 'MARIA', qualificacao_socio: 'Sócia' }],
      emails: ['a@empresa.com.br'],
      ddd_telefone_1: '1133334444',
      contacts: [{ name: 'João', email: 'j@empresa.com.br' }],
    }) as Record<string, unknown>;
    expect(out.razao_social).toBe('EMPRESA LTDA');
    expect(out.cnae_fiscal).toBe(6201501);
    expect(out.qsa).toEqual({ redacted: true, count: 1 });
    expect(out.emails).toEqual({ redacted: true, count: 1 });
    expect(out.contacts).toEqual({ redacted: true, count: 1 });
    expect(JSON.stringify(out)).not.toContain('MARIA');
    expect(JSON.stringify(out)).not.toContain('a@empresa.com.br');
  });

  it('null/undefined passam intactos', () => {
    expect(redactEnrichmentRawData(null)).toBeNull();
    expect(redactEnrichmentRawData(undefined)).toBeUndefined();
  });
});
