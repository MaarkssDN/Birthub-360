import { describe, expect, it } from 'vitest';
import {
  detectPiiCategories,
  prepareOutboundMessage,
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
      expect(redactedPiiCategories).toEqual(expect.arrayContaining(['cpf', 'phone', 'email']));
    });

    it('preserva HTML quando stripHtml=false (caminho e-mail HTML futuro)', () => {
      const { sanitizedBody } = sanitizeOutboundMessageBody('<p>Oi</p>', { stripHtml: false });
      expect(sanitizedBody).toBe('<p>Oi</p>');
    });
  });

  describe('normalização de texto simples', () => {
    it('preserva comparações, caracteres literais e texto Unicode', () => {
      const text = 'Preço: 3 < 5 e 9 > 2; revisão <10, ação & café';
      expect(sanitizeFreeTextVariable(text).cleanValue).toBe(text);
      expect(sanitizeOutboundMessageBody(text).sanitizedBody).toBe(text);
    });

    it('remove marcação e chaves de template, mantendo chaves isoladas', () => {
      const text = 'Olá {{nome}}: <b>amanhã</b> e {referência}';
      const clean = 'Olá nome: amanhã e {referência}';
      expect(sanitizeFreeTextVariable(text).cleanValue).toBe(clean);
      expect(sanitizeOutboundMessageBody(clean).sanitizedBody).toBe(clean);
    });

    it('preserva um sinal de comparação sem fechamento após muitas repetições', () => {
      const text = 'saldo < '.repeat(10_000) + 'limite';
      expect(sanitizeOutboundMessageBody(text).sanitizedBody).toBe(text);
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
    it.each(['+55 11 99999-8888', '+5511999998888'])('formato %s → phone', (value) => {
      const r = sanitizeFreeTextVariable(`tel ${value}`);
      expect(r.cleanValue).toContain('[PHONE_REDACTED]');
      expect(r.cleanValue).not.toContain('[CARD_REDACTED]');
      expect(r.redactedCategories).toContain('phone');
      expect(r.redactedCategories).not.toContain('credit_card');
      expect(detectPiiCategories(value)).toContain('phone');
      expect(detectPiiCategories(value)).not.toContain('credit_card');
    });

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
  describe('prepareOutboundMessage — decisão final redigir-e-enviar/bloquear', () => {
    it('PII comum: redige e envia, reportando só categorias', () => {
      const decision = prepareOutboundMessage('Olá Maria, confirme o CPF 123.456.789-01');
      expect(decision.action).toBe('send');
      if (decision.action === 'send') {
        expect(decision.body).not.toContain('123.456.789-01');
        expect(decision.body).toContain('[CPF_REDACTED]');
      }
      expect(decision.redactedPiiCategories).toEqual(['cpf']);
    });

    it('dado clínico: bloqueia sem devolver o corpo', () => {
      const decision = prepareOutboundMessage('Segue prontuario: ABC-123');
      expect(decision.action).toBe('block');
      if (decision.action === 'block') {
        expect(decision.reason).toBe('sensitive_data');
      }
      expect(decision).not.toHaveProperty('body');
    });

    it('placeholder residual: bloqueia (fail-closed, nunca literal ao cliente)', () => {
      const decision = prepareOutboundMessage('Olá {{contact_name}}, tudo bem?');
      expect(decision.action).toBe('block');
      if (decision.action === 'block') {
        expect(decision.reason).toBe('unresolved_placeholder');
      }
    });

    it('mensagem limpa: envia intacta, sem categorias', () => {
      const decision = prepareOutboundMessage('Olá Maria, vale uma conversa de 10 minutos?');
      expect(decision).toEqual({
        action: 'send',
        body: 'Olá Maria, vale uma conversa de 10 minutos?',
        redactedPiiCategories: [],
      });
    });
  });

  describe('anti-encoding — fragmentação invisível não pode vazar (fail-closed)', () => {
    it('CPF com zero-width, espaços ou hífens é redigido', () => {
      for (const texto of ['CPF 123.456.789\u200b-01', 'CPF 123 456 789 01', 'CPF 123-456-789-01']) {
        const decision = prepareOutboundMessage(texto);
        expect(decision.action).toBe('send');
        expect(decision.redactedPiiCategories).toContain('cpf');
        if (decision.action === 'send') expect(decision.body).not.toMatch(/\d{3}/);
      }
    });

    it('dígitos fullwidth e e-mail com zero-width são detectados', () => {
      expect(detectPiiCategories('CPF １２３.４５６.７８９-０１')).toContain('cpf');
      expect(detectPiiCategories('maria\u200b@empresa-exemplo.com')).toContain('email');
    });

    it('cartão com pontos e prontuário acentuado não escapam', () => {
      expect(detectPiiCategories('cartão 4111.1111.1111.1111')).toContain('credit_card');
      const decision = prepareOutboundMessage('Segue prontuário: ABC-123');
      expect(decision.action).toBe('block');
    });

    it('e-mail ofuscado [at]/(at) e celular com 9 separado são redigidos', () => {
      expect(detectPiiCategories('maria [at] empresa-exemplo.com')).toContain('email');
      expect(detectPiiCategories('maria(at)empresa-exemplo.com.br')).toContain('email');
      expect(detectPiiCategories('WhatsApp 11 9 9999 8888')).toContain('phone');
      expect(detectPiiCategories('Reunião at 10h na empresa')).toEqual([]);
    });

    it('e-mail "arroba/ponto" por extenso e número dígito a dígito são redigidos', () => {
      expect(detectPiiCategories('maria arroba empresa-exemplo ponto com')).toContain('email');
      const decision = prepareOutboundMessage('Meu número é 1 1 9 9 9 9 9 8 8 8 8');
      expect(decision.action).toBe('send');
      if (decision.action === 'send') expect(decision.body).not.toMatch(/\d/);
      expect(detectPiiCategories('A arroba é um símbolo')).toEqual([]);
      expect(detectPiiCategories('passos 1 2 3 4 5')).toEqual([]);
    });

    it('CNPJ só redige com checksum válido', () => {
      expect(detectPiiCategories('CNPJ 11.222.333/0001-81')).toContain('cnpj');
      expect(detectPiiCategories('pedido 12.345.678/0001-90')).toEqual([]);
    });

    it('financeiro rotulado redige inteiro; UUID sem rótulo passa', () => {
      const pix = prepareOutboundMessage('chave pix: 123e4567-e89b-12d3-a456-426614174000');
      expect(pix.redactedPiiCategories).toContain('token');
      const boleto = prepareOutboundMessage(
        'linha digitável: 34191.79001 01043.510047 91020.150008 7 96410000026000',
      );
      expect(boleto.action).toBe('send');
      if (boleto.action === 'send') expect(boleto.body).not.toMatch(/\d{5}/);
      expect(detectPiiCategories('reserva 123e4567-e89b-12d3-a456-426614174000')).toEqual([]);
    });

    it('RG rotulado redige como document; protocolo sem rótulo passa', () => {
      expect(detectPiiCategories('RG 12.345.678-9 do responsável')).toContain('document');
      expect(detectPiiCategories('protocolo 12.345.678-9 registrado')).toEqual([]);
    });

    it('nascimento e placa rotulados redigem; data de reunião passa', () => {
      expect(detectPiiCategories('data de nascimento: 01/02/1990')).toContain('document');
      expect(detectPiiCategories('placa ABC1D23 do veículo')).toContain('document');
      expect(detectPiiCategories('reunião em 01/02/2026')).toEqual([]);
    });

    it('segredo rotulado redige como token; código do pedido passa', () => {
      expect(detectPiiCategories('senha: Exemplo123')).toContain('token');
      expect(detectPiiCategories('código de verificação: 483920')).toContain('token');
      expect(detectPiiCategories('código do pedido: 483920')).toEqual([]);
    });

    it('dado bancário rotulado redige como token; sala de reunião passa', () => {
      expect(detectPiiCategories('agência 1234 conta 56789-0')).toContain('token');
      expect(detectPiiCategories('IBAN BR18 0036 0305 0000 1000 9795 493C 1')).toContain('token');
      expect(detectPiiCategories('sala 1234 reunião 56789')).toEqual([]);
    });

    it('passaporte, título e CNH rotulados redigem como document', () => {
      expect(detectPiiCategories('passaporte: CS123456')).toContain('document');
      expect(detectPiiCategories('título de eleitor 1234 5678 9012')).toContain('document');
      expect(detectPiiCategories('CNH: 12345678901')).toContain('document');
    });

    it('PIS/NIS e cartão SUS rotulados redigem como document', () => {
      expect(detectPiiCategories('PIS: 123.45678.90-1')).toContain('document');
      expect(detectPiiCategories('NIS 12345678901')).toContain('document');
      expect(detectPiiCategories('cartão SUS: 123 4567 8901 2345')).toContain('document');
      expect(detectPiiCategories('pedido 123.45678.90-1')).toEqual([]);
    });

    it('CTPS, renavam e chassi rotulados redigem como document', () => {
      expect(detectPiiCategories('CTPS: 1234567/001-SP')).toContain('document');
      expect(detectPiiCategories('renavam: 12345678901')).toContain('document');
      expect(detectPiiCategories('chassi: 9BWZZZ377VT004251')).toContain('document');
      expect(detectPiiCategories('modelo 9BWZZZ377VT004251')).toEqual([]);
    });

    it('RNM/RNE rotulado redige como document; registro profissional passa', () => {
      expect(detectPiiCategories('RNM: F123456-7')).toContain('document');
      expect(detectPiiCategories('CRM 123456-SP')).toEqual([]);
    });

    it('chave de API/token rotulado e AKIA redigem como token', () => {
      expect(detectPiiCategories('api key: sk-exemplo123456789')).toContain('token');
      expect(detectPiiCategories('token de acesso: abc123def456')).toContain('token');
      expect(detectPiiCategories('chave AKIAIOSFODNN7EXAMPLE')).toContain('token');
      expect(detectPiiCategories('pedido sk-exemplo123')).toEqual([]);
    });

    it('credencial em URL e chave privada redigem como token', () => {
      expect(detectPiiCategories('https://usuario:senha123@exemplo.com/painel')).toContain('token');
      expect(detectPiiCategories('-----BEGIN PRIVATE KEY-----')).toContain('token');
      expect(detectPiiCategories('https://exemplo.com/painel')).toEqual([]);
    });

    it('benefício INSS/NB rotulado redige como document', () => {
      expect(detectPiiCategories('benefício INSS: 123.456.789-0')).toContain('document');
      expect(detectPiiCategories('NB 1234567890')).toContain('document');
      expect(detectPiiCategories('protocolo 1234567890')).toEqual([]);
    });

    it('matrícula de certidão rotulada redige como document', () => {
      expect(detectPiiCategories('matrícula da certidão: 123456 01 55 2020 1 00001 001 0000001 01')).toContain('document');
      expect(detectPiiCategories('código 123456 01 55')).toEqual([]);
    });

    it('carteirinha de convênio rotulada redige como document', () => {
      expect(detectPiiCategories('carteirinha do convênio: 123456789012345')).toContain('document');
      expect(detectPiiCategories('pedido 123456789012345')).toEqual([]);
    });

    it('processo CNJ rotulado redige como document', () => {
      expect(detectPiiCategories('processo: 1234567-89.2024.8.26.0100')).toContain('document');
      expect(detectPiiCategories('pedido 1234567-89')).toEqual([]);
    });

    it('nome da mãe rotulado redige como document', () => {
      expect(detectPiiCategories('nome da mãe: Maria Silva Souza')).toContain('document');
      expect(detectPiiCategories('atendente Maria Silva')).toEqual([]);
    });

    it('endereço residencial rotulado redige; comercial passa', () => {
      expect(detectPiiCategories('endereço residencial: Rua Exemplo, 123')).toContain('document');
      expect(detectPiiCategories('endereço comercial: Rua Exemplo, 123')).toEqual([]);
    });

    it('coordenadas GPS rotuladas redigem como document', () => {
      expect(detectPiiCategories('coordenadas do cliente: -21.1775, -47.8103')).toContain('document');
      expect(detectPiiCategories('preços: 23.50, 46.60')).toEqual([]);
    });

    it('CVV e validade do cartão rotulados redigem como token', () => {
      expect(detectPiiCategories('cvv: 123')).toContain('token');
      expect(detectPiiCategories('validade do cartão: 12/28')).toContain('token');
      expect(detectPiiCategories('promoção válida até 12/28')).toEqual([]);
    });

    it('frase de recuperação rotulada redige como token', () => {
      expect(detectPiiCategories('seed phrase: alpha bravo charlie delta')).toContain('token');
      expect(detectPiiCategories('frase da campanha: alpha bravo charlie')).toEqual([]);
    });

    it('PIN rotulado redige como token', () => {
      expect(detectPiiCategories('pin do cartão: 1234')).toContain('token');
      expect(detectPiiCategories('sala 1234 do prédio')).toEqual([]);
    });

    it('IMEI rotulado redige como document', () => {
      expect(detectPiiCategories('imei: 35 123456 789012 3')).toContain('document');
      expect(detectPiiCategories('imei 351234567890123')).toContain('document');
      expect(detectPiiCategories('aparelho modelo 3512 em garantia')).toEqual([]);
    });
  });

});
