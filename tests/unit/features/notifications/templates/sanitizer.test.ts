import { describe, expect, it } from 'vitest';
import {
  decodeHtmlEntities,
  detectPiiCategories,
  sanitizeFreeTextVariable,
  sanitizeOutboundMessageBody,
  sanitizeWhatsAppTemplatePayload,
} from '../../../../../src/features/notifications/templates/sanitizer.js';

describe('[67 · Teca] Sanitização de templates e mensagens outbound (LGPD)', () => {
  describe('sanitizeFreeTextVariable — mascaramento de PII', () => {
    it('redige CPF, e-mail e telefone em qualquer formato BR comum', () => {
      const cpf = sanitizeFreeTextVariable('CPF 123.456.789-01');
      expect(cpf.cleanValue).toBe('CPF [CPF_REDACTED]');
      expect(cpf.wasRedacted).toBe(true);

      const email = sanitizeFreeTextVariable('contato maria.silva@empresa.com.br');
      expect(email.cleanValue).toBe('contato [EMAIL_REDACTED]');

      const phoneParen = sanitizeFreeTextVariable('Ligue (11) 99999-8888');
      expect(phoneParen.cleanValue).toBe('Ligue [PHONE_REDACTED]');

      const phoneDdd = sanitizeFreeTextVariable('retornar para 11 3333-4444');
      expect(phoneDdd.cleanValue).toBe('retornar para [PHONE_REDACTED]');

      // 11 dígitos corridos é ambíguo (CPF×celular com DDD): o fail-closed garante que
      // NUNCA vaza em claro — a categoria pode sair como cpf/phone conforme o padrão que
      // casar primeiro, mas o valor é sempre substituído por placeholder.
      const phoneMobileCompact = sanitizeFreeTextVariable('whats 11999998888 urgente');
      expect(phoneMobileCompact.cleanValue).not.toContain('11999998888');
      expect(phoneMobileCompact.cleanValue).toMatch(/\[(CPF|PHONE)_REDACTED\]/);
      expect(phoneMobileCompact.wasRedacted).toBe(true);
    });

    it('NÃO mascara intervalos de data nem números de pedido sem formato telefônico', () => {
      const range = sanitizeFreeTextVariable('vigência 2024-2025 renovada');
      expect(range.cleanValue).toBe('vigência 2024-2025 renovada');
      expect(range.wasRedacted).toBe(false);

      const order = sanitizeFreeTextVariable('pedido 12345678 aprovado');
      expect(order.cleanValue).toBe('pedido 12345678 aprovado');
    });

    it('remove HTML/scripts e não permite injeção de placeholders aninhados', () => {
      const xss = sanitizeFreeTextVariable('<script>alert(1)</script>{{cpf}}');
      expect(xss.cleanValue).not.toContain('<script>');
      expect(xss.cleanValue).not.toContain('{{');
      expect(xss.cleanValue).not.toContain('}}');
    });
  });

  describe('sanitizeWhatsAppTemplatePayload — whitelist fail-closed', () => {
    it('bloqueia variáveis fora da whitelist e lança erro (fail-closed)', () => {
      expect(() =>
        sanitizeWhatsAppTemplatePayload({
          templateBody: 'Olá {{firstName}}',
          allowedVariables: ['firstName'],
          variables: { firstName: 'Ana', secret: 'x' },
        }),
      ).toThrow(/Variáveis não autorizadas/);
    });

    it('redige PII no valor da variável E no templateBody literal', () => {
      const result = sanitizeWhatsAppTemplatePayload({
        templateBody: 'Olá {{firstName}}, seu CPF é 123.456.789-01. Obs: {{notes}}',
        allowedVariables: ['firstName', 'notes'],
        variables: {
          firstName: 'Mariana',
          notes: 'retornar no (21) 98888-7777 ou maria@teste.com',
        },
      });

      expect(result.renderedText).not.toContain('123.456.789-01');
      expect(result.renderedText).not.toContain('(21) 98888-7777');
      expect(result.renderedText).not.toContain('maria@teste.com');
      expect(result.renderedText).toContain('[PHONE_REDACTED]');
      expect(result.renderedText).toContain('[EMAIL_REDACTED]');
      expect(result.redactedVariables).toContain('notes');
      expect(result.redactedPiiCategories).toEqual(
        expect.arrayContaining(['cpf', 'phone', 'email']),
      );
    });
  });

  describe('sanitizeOutboundMessageBody — passada final fail-closed', () => {
    it('redige PII residual no corpo renderizado e remove tags HTML', () => {
      const { sanitizedBody, redactedPiiCategories } = sanitizeOutboundMessageBody(
        'Confirmado! Dados: CPF 111.222.333-44, tel (11) 98765-4321, <b>email</b> a@b.com',
      );
      expect(sanitizedBody).not.toContain('111.222.333-44');
      expect(sanitizedBody).not.toContain('(11) 98765-4321');
      expect(sanitizedBody).not.toContain('a@b.com');
      expect(sanitizedBody).not.toContain('<b>');
      expect(redactedPiiCategories).toEqual(
        expect.arrayContaining(['cpf', 'phone', 'email']),
      );
    });

    it('preserva HTML quando stripHtml=false (caminho e-mail HTML futuro)', () => {
      const { sanitizedBody } = sanitizeOutboundMessageBody('<p>Oi</p>', { stripHtml: false });
      expect(sanitizedBody).toBe('<p>Oi</p>');
    });
  });

  // Regressões ACH-01/ACH-02 do parecer Silas (REPROVADO adae9741f1)
  describe('ACH-01 — PII fragmentada por tags HTML não pode vazar (fail-closed)', () => {
    it('CPF quebrado por <b> é redigido em sanitizeFreeTextVariable', () => {
      const r = sanitizeFreeTextVariable('CPF 123.<b>456</b>.789-01');
      expect(r.cleanValue).not.toContain('123.456.789-01');
      expect(r.wasRedacted).toBe(true);
      expect(r.redactedCategories).toContain('cpf');
    });

    it('telefone e e-mail fragmentados por tags são redigidos', () => {
      const tel = sanitizeFreeTextVariable('ligar 11 <b>99999</b>-8888');
      expect(tel.cleanValue).not.toContain('99999');
      expect(tel.wasRedacted).toBe(true);

      const mail = sanitizeFreeTextVariable('maria<b>@</b>empresa.com');
      expect(mail.cleanValue).not.toContain('empresa.com');
      expect(mail.wasRedacted).toBe(true);
    });

    it('sanitizeOutboundMessageBody stripHtml=true redige PII fragmentado', () => {
      const { sanitizedBody, redactedPiiCategories } = sanitizeOutboundMessageBody(
        'CPF 123.<b>456</b>.789-01 e tel 11 <i>99999</i>-8888',
        { stripHtml: true },
      );
      expect(sanitizedBody).not.toContain('123.456.789-01');
      expect(sanitizedBody).not.toContain('99999');
      expect(redactedPiiCategories).toEqual(expect.arrayContaining(['cpf', 'phone']));
    });

    it('sanitizeOutboundMessageBody stripHtml=false ainda redige PII fragmentado (fail-closed vence preservação de HTML)', () => {
      const { sanitizedBody, redactedPiiCategories } = sanitizeOutboundMessageBody(
        'CPF 123.<b>456</b>.789-01 <p>olá</p>',
        { stripHtml: false },
      );
      expect(sanitizedBody).not.toContain('123.456.789-01');
      expect(sanitizedBody).not.toContain('456</b>');
      expect(redactedPiiCategories).toContain('cpf');
      // HTML sem PII continua preservado no modo false
      const clean = sanitizeOutboundMessageBody('<p>sem pii</p>', { stripHtml: false });
      expect(clean.sanitizedBody).toBe('<p>sem pii</p>');
    });

    it('sanitizeWhatsAppTemplatePayload redige PII fragmentado no templateBody', () => {
      const result = sanitizeWhatsAppTemplatePayload({
        templateBody: 'CPF 123.<b>456</b>.789-01 — {{firstName}}',
        allowedVariables: ['firstName'],
        variables: { firstName: 'Ana' },
      });
      expect(result.renderedText).not.toContain('123.456.789-01');
      expect(result.redactedPiiCategories).toContain('cpf');
    });

    it('detectPiiCategories detecta PII fragmentado por tags', () => {
      const cats = detectPiiCategories('CPF 123.<b>456</b>.789-01 maria<b>@</b>x.com');
      expect(cats).toEqual(expect.arrayContaining(['cpf', 'email']));
    });
  });

  describe('ACH-02 — telefone +55 classificado como phone, não credit_card', () => {
    it.each(['+55 11 99999-8888', '+5511999998888'])(
      'formato %s → phone',
      (value) => {
        const r = sanitizeFreeTextVariable(`tel ${value}`);
        expect(r.cleanValue).toContain('[PHONE_REDACTED]');
        expect(r.cleanValue).not.toContain('[CARD_REDACTED]');
        expect(r.redactedCategories).toContain('phone');
        expect(r.redactedCategories).not.toContain('credit_card');
        expect(detectPiiCategories(value)).toContain('phone');
        expect(detectPiiCategories(value)).not.toContain('credit_card');
      },
    );

    it('cartão de crédito válido (Luhn) continua credit_card', () => {
      const r = sanitizeFreeTextVariable('cartão 4111 1111 1111 1111');
      expect(r.redactedCategories).toContain('credit_card');
      expect(r.cleanValue).toContain('[CARD_REDACTED]');
    });
  });

  describe('detectPiiCategories — auditoria LGPD sem vazar o dado', () => {
    it('retorna apenas categorias, nunca os valores encontrados', () => {
      const categories = detectPiiCategories('CPF 123.456.789-01 e mail x@y.com');
      expect(categories).toEqual(expect.arrayContaining(['cpf', 'email']));
      const serialized = JSON.stringify(categories);
      expect(serialized).not.toContain('123.456.789-01');
      expect(serialized).not.toContain('x@y.com');
    });

    it('retorna lista vazia para texto sem PII', () => {
      expect(detectPiiCategories('mensagem comercial comum')).toEqual([]);
      expect(detectPiiCategories('')).toEqual([]);
    });
  });

  describe('ACH-03 / C-1 — decodificação de entidades HTML antes da varredura de PII', () => {
    it('decodeHtmlEntities decodifica entidades decimais, hexadecimais e nomeadas', () => {
      expect(decodeHtmlEntities('user&#64;example&#46;com')).toBe('user@example.com');
      expect(decodeHtmlEntities('user&#x40;example&#x2e;com')).toBe('user@example.com');
      expect(decodeHtmlEntities('user&commat;example&period;com')).toBe('user@example.com');
      expect(decodeHtmlEntities('123&period;&lt;b&gt;456&lt;&sol;b&gt;&period;789&hyphen;01')).toBe(
        '123.<b>456</b>.789-01',
      );
      expect(decodeHtmlEntities('&lpar;11&rpar;&nbsp;99999&dash;8888')).toBe('(11) 99999-8888');
    });

    it('redige e-mail ofuscado com &#64;, &#x40; e entidades nomeadas (&commat;, &period;)', () => {
      const decEmail = sanitizeFreeTextVariable('contato user&#64;example&#46;com');
      expect(decEmail.cleanValue).toBe('contato [EMAIL_REDACTED]');
      expect(decEmail.wasRedacted).toBe(true);
      expect(decEmail.redactedCategories).toContain('email');

      const hexEmail = sanitizeFreeTextVariable('contato user&#x40;example&#x2E;com');
      expect(hexEmail.cleanValue).toBe('contato [EMAIL_REDACTED]');
      expect(hexEmail.wasRedacted).toBe(true);
      expect(hexEmail.redactedCategories).toContain('email');

      const namedEmail = sanitizeFreeTextVariable('contato user&commat;example&period;com');
      expect(namedEmail.cleanValue).toBe('contato [EMAIL_REDACTED]');
      expect(namedEmail.redactedCategories).toContain('email');
    });

    it('redige CPF e telefone ofuscados com entidades decimais/hexadecimais e tags encodadas (&lt;b&gt;)', () => {
      const obfuscatedCpf = sanitizeFreeTextVariable(
        'CPF 123&#46;&lt;b&gt;456&lt;/b&gt;&#46;789&#45;01',
      );
      expect(obfuscatedCpf.cleanValue).toBe('CPF [CPF_REDACTED]');
      expect(obfuscatedCpf.wasRedacted).toBe(true);
      expect(obfuscatedCpf.redactedCategories).toContain('cpf');

      const numericDigitsCpf = sanitizeFreeTextVariable(
        'CPF &#49;&#50;&#51;.&#52;&#53;&#54;.&#55;&#56;&#57;-&#48;&#49;',
      );
      expect(numericDigitsCpf.cleanValue).toBe('CPF [CPF_REDACTED]');
      expect(numericDigitsCpf.redactedCategories).toContain('cpf');

      const obfuscatedPhone = sanitizeFreeTextVariable(
        'Ligue &#40;11&#41;&nbsp;99999&#45;8888 ou &plus;55&nbsp;11&nbsp;98888&hyphen;7777',
      );
      expect(obfuscatedPhone.cleanValue).not.toContain('99999');
      expect(obfuscatedPhone.cleanValue).not.toContain('98888');
      expect(obfuscatedPhone.redactedCategories).toContain('phone');
    });

    it('sanitizeOutboundMessageBody (stripHtml true e false) e detectPiiCategories detectam PII com entidades HTML', () => {
      const payload = 'Email user&#64;example&#46;com e CPF 123&period;&lt;b&gt;456&lt;/b&gt;&period;789&#45;01';

      expect(detectPiiCategories(payload)).toEqual(expect.arrayContaining(['email', 'cpf']));

      const stripped = sanitizeOutboundMessageBody(payload, { stripHtml: true });
      expect(stripped.sanitizedBody).not.toContain('example');
      expect(stripped.sanitizedBody).not.toContain('123');
      expect(stripped.redactedPiiCategories).toEqual(expect.arrayContaining(['email', 'cpf']));

      const htmlMode = sanitizeOutboundMessageBody(`<p>${payload}</p>`, { stripHtml: false });
      expect(htmlMode.sanitizedBody).not.toContain('example');
      expect(htmlMode.sanitizedBody).not.toContain('123');
      expect(htmlMode.redactedPiiCategories).toEqual(expect.arrayContaining(['email', 'cpf']));
    });

    it('bloqueia bypasses avançados: zeros à esquerda (&#0000064;), ausência de ponto-e-vírgula (&#64 / &#x40 / &commat) e caracteres zero-width/soft-hyphen', () => {
      const zeroPaddedAndNoSemi = sanitizeFreeTextVariable(
        'contato maria&#0000064empresa&#0046com e CPF 123\u200B.456\u00AD.789\uFEFF-01',
      );
      expect(zeroPaddedAndNoSemi.cleanValue).toBe('contato [EMAIL_REDACTED] e CPF [CPF_REDACTED]');
      expect(zeroPaddedAndNoSemi.redactedCategories).toEqual(
        expect.arrayContaining(['email', 'cpf']),
      );
    });
  });
});
