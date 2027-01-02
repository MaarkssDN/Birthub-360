/**
 * N50 — Captura de formulários e landing (núcleo puro).
 *
 * Lacuna que fecha: o schema já tem `PublicLeadConsent` e o
 * tenant-scoping-registry cita `publicLead.service`, mas não havia serviço de
 * captura nesta base. Este módulo valida/normaliza a submissão pública e
 * produz o rascunho de Lead (status inicial do funil, origem marcada) + a
 * prova de consentimento, sem tocar banco/rota.
 *
 * Segurança/LGPD (§24/§26/§27):
 * - organizationId/formId/termos vêm do contexto resolvido no servidor
 *   (formulário publicado), NUNCA do payload público — payload com esses
 *   campos é ignorado.
 * - Consentimento explícito é obrigatório; sem ele nada é capturado.
 * - Honeypot preenchido = rejeição genérica (não ensina o robô).
 * - UTMs passam por allowlist + sanitização (sem PII livre na origem).
 * - Idempotência por submissionId gerado no cliente: reenvio do mesmo
 *   formulário não duplica lead (a fiação deve upsert pela dedupKey).
 */

export interface LeadCaptureContext {
  organizationId: string;
  formId: string;
  purpose: string;
  termsVersion: string;
  termsText: string;
  now: Date;
}

export interface LeadCaptureError {
  field: string;
  code: string;
  message: string;
}

export interface LeadCaptureDraft {
  dedupKey: string;
  lead: {
    organizationId: string;
    status: 'Lead_Recebido';
    source: string;
    channel: 'formulario';
    tags: string[];
    customFields: {
      contato: { nome: string; email: string; telefone: string | null; empresa: string | null };
      captura: { formId: string; utm: Record<string, string>; mensagem: string | null };
    };
  };
  consent: {
    organizationId: string;
    purpose: string;
    termsVersion: string;
    termsText: string;
    grantedAt: Date;
    source: string;
  };
}

export type LeadCaptureResult =
  | { ok: true; draft: LeadCaptureDraft }
  | { ok: false; errors: LeadCaptureError[] };

const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'] as const;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const SUBMISSION_ID_RE = /^[A-Za-z0-9-]{8,64}$/;

function asRecord(input: unknown): Record<string, unknown> {
  return input && typeof input === 'object' && !Array.isArray(input)
    ? (input as Record<string, unknown>)
    : {};
}

function cleanText(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const text = value.replace(/\s+/g, ' ').trim();
  return text.length > 0 && text.length <= max ? text : null;
}

/** Telefone BR → E.164 (+55DDDNUMERO) ou null se inválido. */
export function normalizeBrPhone(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  let digits = value.replace(/\D/g, '');
  if (digits.startsWith('55') && digits.length > 11) digits = digits.slice(2);
  if (digits.length !== 10 && digits.length !== 11) return null;
  const ddd = Number(digits.slice(0, 2));
  if (ddd < 11 || ddd > 99) return null;
  if (digits.length === 11 && digits[2] !== '9') return null;
  return `+55${digits}`;
}

function sanitizeUtm(input: Record<string, unknown>): Record<string, string> {
  const utm: Record<string, string> = {};
  for (const key of UTM_KEYS) {
    const raw = input[key];
    if (typeof raw !== 'string') continue;
    const value = raw.toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 64);
    if (value) utm[key] = value;
  }
  return utm;
}

export function parseLeadCapture(input: unknown, ctx: LeadCaptureContext): LeadCaptureResult {
  const data = asRecord(input);
  const errors: LeadCaptureError[] = [];
  const fail = (field: string, code: string, message: string) =>
    errors.push({ field, code, message });

  // Honeypot: campo invisível que humano não preenche.
  if (typeof data.website === 'string' && data.website.trim() !== '') {
    return { ok: false, errors: [{ field: 'form', code: 'rejeitado', message: 'Não foi possível enviar. Tente novamente.' }] };
  }

  const nome = cleanText(data.nome, 120);
  if (!nome || nome.length < 2) fail('nome', 'obrigatorio', 'Informe seu nome.');

  const emailRaw = cleanText(data.email, 254)?.toLowerCase() ?? null;
  if (!emailRaw || !EMAIL_RE.test(emailRaw)) fail('email', 'invalido', 'Informe um e-mail válido.');

  let telefone: string | null = null;
  if (data.telefone !== undefined && data.telefone !== null && data.telefone !== '') {
    telefone = normalizeBrPhone(data.telefone);
    if (!telefone) fail('telefone', 'invalido', 'Informe um telefone brasileiro válido com DDD.');
  }

  const empresa = data.empresa === undefined ? null : cleanText(data.empresa, 120);
  if (data.empresa !== undefined && data.empresa !== '' && !empresa)
    fail('empresa', 'invalido', 'Nome da empresa muito longo.');

  const mensagem = data.mensagem === undefined ? null : cleanText(data.mensagem, 1000);
  if (data.mensagem !== undefined && data.mensagem !== '' && !mensagem)
    fail('mensagem', 'invalido', 'Mensagem muito longa (máx. 1000 caracteres).');

  if (data.consentimento !== true)
    fail('consentimento', 'obrigatorio', 'É preciso aceitar o uso dos seus dados para enviar.');

  const submissionId = typeof data.submissionId === 'string' ? data.submissionId : '';
  if (!SUBMISSION_ID_RE.test(submissionId))
    fail('submissionId', 'invalido', 'Envio sem identificador. Recarregue a página e tente de novo.');

  if (!ctx.organizationId || !ctx.formId)
    fail('form', 'nao_configurado', 'Formulário não configurado.');

  if (errors.length > 0 || !nome || !emailRaw) return { ok: false, errors };

  const utm = sanitizeUtm(data);
  const source = utm.utm_source ?? 'landing';
  const tags = ['landing', ...(utm.utm_campaign ? [`campanha:${utm.utm_campaign}`] : [])];

  return {
    ok: true,
    draft: {
      dedupKey: `${ctx.organizationId}:${ctx.formId}:${submissionId}`,
      lead: {
        organizationId: ctx.organizationId,
        status: 'Lead_Recebido',
        source,
        channel: 'formulario',
        tags,
        customFields: {
          contato: { nome, email: emailRaw, telefone, empresa },
          captura: { formId: ctx.formId, utm, mensagem },
        },
      },
      consent: {
        organizationId: ctx.organizationId,
        purpose: ctx.purpose,
        termsVersion: ctx.termsVersion,
        termsText: ctx.termsText,
        grantedAt: ctx.now,
        source: 'landing_360',
      },
    },
  };
}
