import { describe, expect, it } from 'vitest';
import {
  getEmailLink,
  getTelephoneLink,
  getWhatsAppLink,
  validContactEmails,
  validContactPhones,
} from '../contact-links.js';

describe('contact links', () => {
  it('gera links de telefone e WhatsApp para números brasileiros', () => {
    expect(getTelephoneLink('(16) 99999-1234')).toBe('tel:+5516999991234');
    expect(getWhatsAppLink('(16) 99999-1234')).toBe('https://wa.me/5516999991234');
  });

  it('preserva números internacionais que já possuem código do país', () => {
    expect(getTelephoneLink('+1 415 555 0123')).toBe('tel:+14155550123');
    expect(getWhatsAppLink('+1 415 555 0123')).toBe('https://wa.me/14155550123');
  });

  it('não confunde DDD 55 local com código do país nem duplica o 55', () => {
    expect(getWhatsAppLink('(55) 99999-1234')).toBe('https://wa.me/5555999991234');
    expect(getWhatsAppLink('+55 16 99999-1234')).toBe('https://wa.me/5516999991234');
    expect(getWhatsAppLink('5516999991234')).toBe('https://wa.me/5516999991234');
    expect(getWhatsAppLink('123')).toBe('');
    expect(getWhatsAppLink('(16) 99999-1234', { text: 'Olá mundo' })).toBe(
      'https://wa.me/5516999991234?text=Ol%C3%A1%20mundo',
    );
  });

  it('gera mailto validado sem codificar o arroba do destinatário', () => {
    expect(getEmailLink(' Comercial@Empresa.com.br ')).toBe('mailto:comercial@empresa.com.br');
    expect(getEmailLink('inválido')).toBe('');
    expect(getEmailLink(null, { subject: 'Olá mundo', body: 'Linha 1\nLinha 2' })).toBe(
      'mailto:?subject=Ol%C3%A1+mundo&body=Linha+1%0ALinha+2',
    );
  });

  it('remove e-mails, telefones inválidos e duplicados', () => {
    expect(
      validContactEmails(['COMERCIAL@EMPRESA.COM.BR', 'comercial@empresa.com.br', 'inválido']),
    ).toEqual(['comercial@empresa.com.br']);
    expect(validContactPhones(['(16) 99999-1234', '(16) 99999-1234', '123'])).toEqual([
      '(16) 99999-1234',
    ]);
  });
});
