import { describe, expect, it } from 'vitest';
import { normalizeBrPhone, parseLeadCapture, type LeadCaptureContext } from './leadCapture';

const ctx: LeadCaptureContext = {
  organizationId: 'org-1',
  formId: 'form-demo',
  purpose: 'contato comercial',
  termsVersion: 'landing-demo-v1',
  termsText: 'Autorizo o contato comercial.',
  now: new Date('2027-01-02T12:00:00Z'),
};

const valid = {
  nome: '  Maria   Silva ',
  email: 'MARIA@Empresa.com.br',
  telefone: '(16) 99999-1234',
  empresa: 'Empresa Exemplo',
  mensagem: 'Quero uma demonstração.',
  consentimento: true,
  submissionId: 'sub-12345678',
  utm_source: 'Google Ads!',
  utm_campaign: 'Demo_Janeiro',
  utm_evil: 'ignorar',
};

describe('parseLeadCapture (N50)', () => {
  it('captura válida entra no funil com origem marcada e consentimento', () => {
    const r = parseLeadCapture(valid, ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.draft.lead.status).toBe('Lead_Recebido');
    expect(r.draft.lead.source).toBe('googleads');
    expect(r.draft.lead.channel).toBe('formulario');
    expect(r.draft.lead.tags).toContain('campanha:demo_janeiro');
    expect(r.draft.lead.customFields.contato).toEqual({
      nome: 'Maria Silva',
      email: 'maria@empresa.com.br',
      telefone: '+5516999991234',
      empresa: 'Empresa Exemplo',
    });
    expect(r.draft.lead.customFields.captura.utm).not.toHaveProperty('utm_evil');
    expect(r.draft.consent).toMatchObject({
      organizationId: 'org-1',
      termsVersion: 'landing-demo-v1',
      source: 'landing_360',
    });
    expect(r.draft.dedupKey).toBe('org-1:form-demo:sub-12345678');
  });

  it('sem UTM a origem é landing; tenant do payload é ignorado (§26)', () => {
    const r = parseLeadCapture(
      { ...valid, utm_source: undefined, organizationId: 'org-do-atacante' },
      ctx,
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.draft.lead.source).toBe('landing');
    expect(r.draft.lead.organizationId).toBe('org-1');
  });

  it('sem consentimento não captura (LGPD)', () => {
    const r = parseLeadCapture({ ...valid, consentimento: false }, ctx);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errors.map((e) => e.field)).toContain('consentimento');
  });

  it('honeypot preenchido rejeita de forma genérica', () => {
    const r = parseLeadCapture({ ...valid, website: 'http://spam.example' }, ctx);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errors).toHaveLength(1);
    expect(r.errors[0].code).toBe('rejeitado');
  });

  it('erros acumulam em pt-BR: nome, e-mail, telefone, submissionId', () => {
    const r = parseLeadCapture(
      { nome: '', email: 'nao-e-email', telefone: '123', consentimento: true },
      ctx,
    );
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errors.map((e) => e.field).sort()).toEqual([
      'email',
      'nome',
      'submissionId',
      'telefone',
    ]);
  });

  it('telefone é opcional', () => {
    const r = parseLeadCapture({ ...valid, telefone: undefined }, ctx);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.draft.lead.customFields.contato.telefone).toBeNull();
  });
});

describe('normalizeBrPhone', () => {
  it('aceita fixo, celular e prefixo 55', () => {
    expect(normalizeBrPhone('16 3232-1234')).toBe('+551632321234');
    expect(normalizeBrPhone('+55 11 98765-4321')).toBe('+5511987654321');
  });
  it('rejeita DDD inválido e celular sem 9', () => {
    expect(normalizeBrPhone('(05) 99999-1234')).toBeNull();
    expect(normalizeBrPhone('(16) 89999-1234')).toBeNull();
    expect(normalizeBrPhone('abc')).toBeNull();
  });
});
