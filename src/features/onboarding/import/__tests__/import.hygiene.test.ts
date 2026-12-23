import { describe, expect, it } from 'vitest';
import {
  normalizeEmail,
  normalizeImportHeader,
  normalizePhoneBR,
  sanitizeContactRecord,
  validateContactRow,
} from '../import.hygiene.js';

describe('[28 · Milo] Higienização em lote de contatos importados', () => {
  it('normaliza cabeçalhos PT-BR/EN por alias', () => {
    expect(normalizeImportHeader('E-mail')).toBe('e_mail');
    expect(normalizeImportHeader('Nome Completo')).toBe('nome_completo');
    expect(normalizeImportHeader('Organização')).toBe('organizacao');

    const { contact, reasons } = sanitizeContactRecord({
      'Nome Completo': '  Maria   Silva ',
      'E-mail': ' MARIA@Exemplo.com ',
      WhatsApp: '(11) 99999-0000',
      Empresa: ' Acme  LTDA ',
    });
    expect(reasons).toEqual([]);
    expect(contact).toEqual({
      nome: 'Maria Silva',
      email: 'maria@exemplo.com',
      telefone: '+5511999990000',
      empresa: 'Acme LTDA',
    });
  });

  it('normaliza telefone brasileiro com/sem país e rejeita inválido', () => {
    expect(normalizePhoneBR('+55 11 99999-0000')).toBe('+5511999990000');
    expect(normalizePhoneBR('11 3333-4444')).toBe('+551133334444');
    expect(normalizePhoneBR('1199999000')).toBe(''); // 10 dígitos começando com 9
    expect(normalizePhoneBR('123')).toBe('');
    expect(normalizeEmail('  A@B.COM ')).toBe('a@b.com');
  });

  it('rejeita com motivos: sem nome, email inválido, sem canal', () => {
    expect(sanitizeContactRecord({ email: 'a@b.com' }).reasons).toContain('nome obrigatório');
    expect(sanitizeContactRecord({ nome: 'Maria', email: 'não-é-email' }).reasons[0]).toMatch(
      /email inválido/,
    );
    expect(sanitizeContactRecord({ nome: 'Maria' }).reasons).toContain('informe email ou telefone');
    expect(sanitizeContactRecord({ nome: 'Maria', telefone: '123' }).reasons[0]).toMatch(
      /telefone inválido/,
    );
  });
});

describe('[28 · Milo] Cobertura delta: validateContactRow', () => {
  it('devolve motivos da higienização', () => {
    expect(validateContactRow({ record: { nome: 'Maria', email: 'maria@exemplo.com' } })).toEqual(
      [],
    );
    expect(validateContactRow({ record: {} })).toContain('nome obrigatório');
  });
});
