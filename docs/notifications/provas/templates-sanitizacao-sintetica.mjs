// Prova sintética — Agente 67 (Teca), desenho templates/sanitização.
// NÃO é código de produção. Importa os módulos REAIS da base (sanitizer.ts e
// templateRenderer.service.ts) via type-stripping do Node e modela os dois
// pipelines: (a) atual — só variáveis sanitizadas, corpo literal sem passada
// final; (b) proposto — passada final fail-closed sobre o corpo renderizado.
// Dados 100% sintéticos. Rodar:
// node --experimental-transform-types --test docs/notifications/provas/templates-sanitizacao-sintetica.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  detectPiiCategories,
  sanitizeFreeTextVariable,
  sanitizeOutboundMessageBody,
} from '../../../src/features/notifications/templates/sanitizer.ts';
import { cadenceTemplateRendererService } from '../../../src/services/cadence/templateRenderer.service.ts';

// Espelha CadenceDispatchers.ts:148-158 (variáveis sanitizadas) + :173-175 (render strict).
function pipelineAtual(templateRef, context) {
  const sanitized = {};
  for (const [key, value] of Object.entries(context)) {
    sanitized[key] = value === null ? null : sanitizeFreeTextVariable(value).cleanValue || null;
  }
  return cadenceTemplateRendererService.render(templateRef, sanitized, { strict: true });
}

// Proposto (§4 do desenho): mesma renderização + passada final sobre o corpo.
function pipelineProposto(templateRef, context) {
  const rendered = pipelineAtual(templateRef, context);
  return sanitizeOutboundMessageBody(rendered);
}

const CONTEXTO = { contact_name: 'Maria Sintética', company_name: 'Empresa Exemplo LTDA' };

test('L1 reproduzida: PII literal no templateRef vaza no pipeline atual', () => {
  const template =
    'Olá {{contact_name}}, confirme o CPF 123.456.789-01 pelo e-mail maria@exemplo.com ou (11) 99999-8888.';
  const atual = pipelineAtual(template, CONTEXTO);
  assert.match(atual, /123\.456\.789-01/);
  assert.match(atual, /maria@exemplo\.com/);
  assert.match(atual, /99999-8888/);
});

test('proposto: passada final redige PII literal e reporta só categorias', () => {
  const template =
    'Olá {{contact_name}}, confirme o CPF 123.456.789-01 pelo e-mail maria@exemplo.com ou (11) 99999-8888.';
  const { sanitizedBody, redactedPiiCategories } = pipelineProposto(template, CONTEXTO);
  assert.doesNotMatch(sanitizedBody, /123\.456\.789-01|maria@exemplo\.com|99999-8888/);
  assert.match(sanitizedBody, /Maria Sintética/); // saudação legítima preservada
  assert.deepEqual([...redactedPiiCategories].sort(), ['cpf', 'email', 'phone']);
});

test('PII dentro de variável já é redigida hoje (variável sanitizada)', () => {
  const atual = pipelineAtual('Olá {{contact_name}}', {
    contact_name: 'Maria CPF 123.456.789-01',
  });
  assert.doesNotMatch(atual, /123\.456\.789-01/);
});

test('PII fragmentada por tags no corpo é redigida na passada final', () => {
  const { sanitizedBody, redactedPiiCategories } = pipelineProposto(
    'Olá {{contact_name}}, CPF 123.<b>456</b>.789-01',
    CONTEXTO,
  );
  assert.doesNotMatch(sanitizedBody, /456/);
  assert.ok(redactedPiiCategories.includes('cpf'));
});

test('assunto de e-mail (1ª linha) também precisa da passada final', () => {
  const rendered = pipelineAtual('Proposta para CPF 123.456.789-01\nOlá {{contact_name}}', CONTEXTO);
  const [subject] = rendered.split('\n');
  assert.match(subject, /123\.456\.789-01/); // hoje: assunto sem varredura
  const { sanitizedBody } = sanitizeOutboundMessageBody(subject);
  assert.doesNotMatch(sanitizedBody, /123\.456\.789-01/);
});

test('sem falso positivo: pedido, período e preço passam intactos', () => {
  const limpo = 'Pedido 12345 confirmado para o período 2024-2025, total R$ 1.299,90.';
  const { sanitizedBody, redactedPiiCategories } = sanitizeOutboundMessageBody(limpo);
  assert.equal(sanitizedBody, limpo);
  assert.deepEqual(redactedPiiCategories, []);
});

test('URL de reunião/booking não é redigida', () => {
  const url = 'https://app.birthub360.com.br/book/maria-sintetica-30min';
  const { sanitizedBody, redactedPiiCategories } = sanitizeOutboundMessageBody(
    `Agende aqui: ${url}`,
  );
  assert.match(sanitizedBody, /book\/maria-sintetica-30min/);
  assert.deepEqual(redactedPiiCategories, []);
});

test('auditoria LGPD: detectPiiCategories nunca retorna valores', () => {
  const cats = detectPiiCategories('CPF 123.456.789-01 e maria@exemplo.com');
  assert.deepEqual([...cats].sort(), ['cpf', 'email']);
  assert.ok(!JSON.stringify(cats).includes('123'));
});

test('injeção de placeholder via variável é neutralizada', () => {
  const atual = pipelineAtual('Olá {{contact_name}}', {
    contact_name: '{{company_name}}',
    company_name: 'Empresa Exemplo LTDA',
  });
  assert.doesNotMatch(atual, /Empresa Exemplo/);
});

// --- Delta pós-G4/LGPD (casos 10–13) ---
import { sanitizeWhatsAppTemplatePayload } from '../../../src/features/notifications/templates/sanitizer.ts';

test('Silas R1: variável desconhecida na cadência bloqueia (strict), nunca vai literal', () => {
  assert.throws(
    () => pipelineAtual('Olá {{contact_name}}, seu código é {{codigo_secreto}}', CONTEXTO),
    /codigo_secreto/,
  );
});

test('Silas R1: variável fora da whitelist do payload WhatsApp lança erro', () => {
  assert.throws(
    () =>
      sanitizeWhatsAppTemplatePayload({
        templateBody: 'Olá {{contact_name}}',
        allowedVariables: ['contact_name'],
        variables: { contact_name: 'Maria', cpf: '123.456.789-01' },
      }),
    /não autorizadas/,
  );
});

test('Dora exceção: dado clínico rotulado é detectado p/ bloqueio, não redigir-e-enviar', () => {
  const cats = detectPiiCategories('Olá, segue prontuario: ABC-123 do paciente');
  assert.ok(cats.includes('clinical_data'));
  const { redactedPiiCategories } = sanitizeOutboundMessageBody(
    'Olá {{contact_name}}, diagnostico: exemplo sintético',
  );
  assert.ok(redactedPiiCategories.includes('clinical_data'));
});

test('limite declarado: saúde sem rótulo não é detectada (depende da Íris 07)', () => {
  assert.deepEqual(detectPiiCategories('O paciente relatou dor no peito ontem'), []);
});

// --- Implementação prepareOutboundMessage (casos 14–17) ---
import { prepareOutboundMessage } from '../../../src/features/notifications/templates/sanitizer.ts';

test('prepareOutboundMessage: PII comum redige e envia (Dora)', () => {
  const d = prepareOutboundMessage('Olá Maria, confirme o CPF 123.456.789-01');
  assert.equal(d.action, 'send');
  assert.doesNotMatch(d.body, /123\.456\.789-01/);
  assert.deepEqual(d.redactedPiiCategories, ['cpf']);
});

test('prepareOutboundMessage: dado clínico bloqueia sem devolver corpo', () => {
  const d = prepareOutboundMessage('Segue prontuario: ABC-123');
  assert.equal(d.action, 'block');
  assert.equal(d.reason, 'sensitive_data');
  assert.ok(!('body' in d));
});

test('prepareOutboundMessage: placeholder residual bloqueia (Silas R1)', () => {
  const d = prepareOutboundMessage('Olá {{contact_name}}, tudo bem?');
  assert.equal(d.action, 'block');
  assert.equal(d.reason, 'unresolved_placeholder');
});

test('prepareOutboundMessage: mensagem limpa envia intacta', () => {
  const d = prepareOutboundMessage('Olá Maria, vale uma conversa de 10 minutos?');
  assert.equal(d.action, 'send');
  assert.equal(d.body, 'Olá Maria, vale uma conversa de 10 minutos?');
  assert.deepEqual(d.redactedPiiCategories, []);
});
