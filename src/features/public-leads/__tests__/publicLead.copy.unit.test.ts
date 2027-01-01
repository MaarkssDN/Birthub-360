import { describe, expect, it } from 'vitest';
import { isHoneypotFilled, publicLeadSchema } from '../publicLead.schema.js';

const valid = {
  nome: 'Mariana Albuquerque',
  email: 'voce@suaempresa.com.br',
  whatsapp: '(11) 99999-9999',
  equipe: '6 a 15',
  consent: true,
  consentTextVersion: 'landing-demo-v1',
  purpose: 'agendamento_demonstracao',
};

describe('publicLeadSchema — artefato de cópia (FIX-LEADS-51)', () => {
  it('nome/e-mail/whatsapp/enums em variante normalizam para a forma limpa', () => {
    const parsed = publicLeadSchema.parse({
      nome: 'Ｍａｒｉａｎａ\u200b Ａｌｂｕｑｕｅｒｑｕｅ',
      email: 'Ｖｏｃｅ＠ＳｕａＥｍｐｒｅｓａ．ｃｏｍ．ｂｒ\ufeff',
      whatsapp: '（１１） ９９９９９-９９９９',
      equipe: '６ ａ １５',
      consent: true,
      consentTextVersion: 'ｌａｎｄｉｎｇ-ｄｅｍｏ-ｖ１',
      purpose: 'ａｇｅｎｄａｍｅｎｔｏ_ｄｅｍｏｎｓｔｒａｃａｏ\u200b',
    });
    expect(parsed.nome).toBe('Mariana Albuquerque');
    expect(parsed.email).toBe('voce@suaempresa.com.br');
    expect(parsed.whatsapp).toBe('5511999999999');
    expect(parsed.equipe).toBe('6 a 15');
    expect(parsed.consentTextVersion).toBe('landing-demo-v1');
    expect(parsed.purpose).toBe('agendamento_demonstracao');
  });

  it('nome só-invisível é required e whatsapp só-invisível vale como ausente', () => {
    const nome = publicLeadSchema.safeParse({ ...valid, nome: '\u200b\ufeff' });
    expect(nome.success).toBe(false);

    const parsed = publicLeadSchema.parse({ ...valid, whatsapp: '\u200b\ufeff' });
    expect(parsed.whatsapp).toBeUndefined();
  });

  it('honeypot só-invisível não descarta lead real; preenchido de verdade segue bot', () => {
    expect(isHoneypotFilled('\u200b\ufeff\u00ad')).toBe(false);
    expect(isHoneypotFilled('https://spam.example')).toBe(true);
    expect(isHoneypotFilled(undefined)).toBe(false);
  });
});
