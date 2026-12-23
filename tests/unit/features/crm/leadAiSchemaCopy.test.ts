import { describe, expect, it } from 'vitest';
import { LeadSchema } from '../../../../src/lib/ai/schemas/lead.schema.js';

describe('LeadSchema (extração IA) — artefato de cópia', () => {
  it('normaliza e-mail/URL/enum fullwidth e invisível dentro dos campos', () => {
    const parsed = LeadSchema.parse({
      nome: 'Ｍａｒｉａ\u200b Silva',
      email: 'ｍａｒｉａ＠ｅｘｅｍｐｌｏ．ｃｏｍ',
      linkedin: 'ｈｔｔｐｓ：／／ｌｉｎｋｅｄｉｎ．ｃｏｍ／ｉｎ／ｍａｒｉａ',
      tamanhoEmpresa: '１１－５０',
      empresa: 'Ａｃｍｅ\ufeff',
    });
    expect(parsed.nome).toBe('Maria Silva');
    expect(parsed.email).toBe('maria@exemplo.com');
    expect(parsed.linkedin).toBe('https://linkedin.com/in/maria');
    expect(parsed.tamanhoEmpresa).toBe('11-50');
    expect(parsed.empresa).toBe('Acme');
  });

  it('nome só-invisível reprova no mínimo, não vira lead fantasma', () => {
    const result = LeadSchema.safeParse({
      nome: '\u200b\ufeff\u00ad',
      email: 'maria@exemplo.com',
    });
    expect(result.success).toBe(false);
  });

  it('opcional só-invisível vale ausente; URL vazia segue aceita', () => {
    const parsed = LeadSchema.parse({
      nome: 'Maria',
      email: 'maria@exemplo.com',
      empresa: '\u200b\ufeff',
      website: '',
      linkedin: '\u200b',
    });
    expect(parsed.empresa).toBeUndefined();
    expect(parsed.website).toBe('');
    expect(parsed.linkedin).toBe('');
  });

  it('inválido real segue rejeitado sem inventar valor', () => {
    expect(
      LeadSchema.safeParse({ nome: 'Maria', email: 'nao-e-email' }).success,
    ).toBe(false);
    expect(
      LeadSchema.safeParse({
        nome: 'Maria',
        email: 'maria@exemplo.com',
        tamanhoEmpresa: 'milhares',
      }).success,
    ).toBe(false);
    expect(
      LeadSchema.safeParse({
        nome: 'Maria',
        email: 'maria@exemplo.com',
        website: 'nao-e-url',
      }).success,
    ).toBe(false);
  });
});
