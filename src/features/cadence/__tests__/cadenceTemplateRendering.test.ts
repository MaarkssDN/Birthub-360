import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CadenceRunState, CadenceTouch } from '../domain/cadence.js';
import { startCadenceRun } from '../domain/cadence.js';

/**
 * Reconciliação 2026-11 (handoff 05-para-17 / DIV-AGENTE-05-001): prova que o pipeline real de
 * despacho de cadência (`infra/dispatchers/CadenceDispatchers.ts`) renderiza os placeholders
 * `{{...}}` dos templates via `CadenceTemplateRendererService` em modo strict — antes disto os
 * placeholders iam literalmente para o lead (ou o serviço existia sem nenhum consumidor).
 */

const sendWhatsAppMessage = vi.fn();
const sendEmail = vi.fn();
const checkOptOutStatus = vi.fn();
const syncActivityToBitrix = vi.fn();
const activityCreate = vi.fn(async () => ({}));
const timelineCreate = vi.fn(async () => ({}));
const loggerWarn = vi.fn();

let leadRow: Record<string, unknown> | null;
let calendarEventRow: Record<string, unknown> | null;
let bookingLinkRow: Record<string, unknown> | null;

vi.mock('../../../lib/prisma.js', () => ({
  prisma: {
    lead: {
      findFirst: vi.fn(async () => leadRow),
    },
    cadenceCalendarEvent: {
      findFirst: vi.fn(async () => calendarEventRow),
    },
    publicBookingLink: {
      findFirst: vi.fn(async () => bookingLinkRow),
    },
    activity: { create: (...args: unknown[]) => activityCreate(...args) },
    timelineEvent: { create: (...args: unknown[]) => timelineCreate(...args) },
  },
}));

vi.mock('../../../lib/logger.js', () => ({
  logger: {
    info: vi.fn(),
    warn: (...args: unknown[]) => loggerWarn(...args),
    error: vi.fn(),
    debug: vi.fn(),
  },
}));

vi.mock('../../../lib/email/mailer.js', () => ({
  sendEmail: (...args: unknown[]) => sendEmail(...args),
  MailerNotConfiguredError: class MailerNotConfiguredError extends Error {},
}));

vi.mock('../../integrations/whatsapp/whatsapp.service.js', () => ({
  sendWhatsAppMessage: (...args: unknown[]) => sendWhatsAppMessage(...args),
}));

vi.mock('../../integrations/bitrix/service/outboundSync.js', () => ({
  syncActivityToBitrix: (...args: unknown[]) => syncActivityToBitrix(...args),
}));

vi.mock('../../../shared/services/optOutCheck.service.js', () => ({
  checkOptOutStatus: (...args: unknown[]) => checkOptOutStatus(...args),
}));

import {
  emailCadenceDispatcher,
  whatsAppCadenceDispatcher,
} from '../infra/dispatchers/CadenceDispatchers.js';

function makeRun(): CadenceRunState {
  return startCadenceRun({
    id: 'run-1',
    organizationId: 'org-1',
    leadId: 'lead-1',
    sequenceId: 'seq-1',
    startedAt: new Date('2026-11-14T12:00:00Z'),
    createdBy: null,
  });
}

function makeTouch(templateRef: string, channel: 'whatsapp' | 'email' = 'whatsapp'): CadenceTouch {
  return { order: 1, channel, delayHoursFromPrevious: 0, templateRef };
}

describe('Pipeline real de cadência — renderização de placeholders via CadenceTemplateRendererService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    checkOptOutStatus.mockResolvedValue({
      blocked: false,
      allowed: true,
      code: null,
      reason: null,
    });
    sendWhatsAppMessage.mockResolvedValue({});
    sendEmail.mockResolvedValue({ messageId: 'msg-1' });
    syncActivityToBitrix.mockResolvedValue(undefined);
    leadRow = {
      contactId: 'contact-1',
      contact: {
        name: 'Maria Silva',
        whatsapp: '+5511999990000',
        phone: null,
        email: 'maria@acme.com',
      },
      company: { tradeName: 'Acme', legalName: 'Acme LTDA' },
    };
    calendarEventRow = null;
    bookingLinkRow = null;
  });

  it('WhatsApp: renderiza {{contact_name}} e {{company_name}} antes de enviar', async () => {
    const outcome = await whatsAppCadenceDispatcher.dispatch(
      makeTouch('Olá {{contact_name}}, tudo bem? Falo da {{company_name}}.'),
      makeRun(),
    );

    expect(outcome.result).toBe('sent');
    expect(sendWhatsAppMessage).toHaveBeenCalledWith(
      'org-1',
      '+5511999990000',
      'Olá Maria Silva, tudo bem? Falo da Acme.\n\nPara não receber mais mensagens como esta, responda SAIR.',
      undefined,
      { leadId: 'lead-1', enforceBusinessWindow: true, requireOptInConsent: true },
    );
  });

  it('WhatsApp: bloqueia o toque (sem chamar provedor) quando placeholder não tem valor nem fallback', async () => {
    const outcome = await whatsAppCadenceDispatcher.dispatch(
      makeTouch('Oi {{contact_name}}, sua reunião é {{meeting_time}}.'),
      makeRun(),
    );

    expect(outcome.result).toBe('failed');
    expect(outcome.error).toContain('meeting_time');
    expect(sendWhatsAppMessage).not.toHaveBeenCalled();
  });

  it('WhatsApp: aplica fallback | default: quando o dado do lead está ausente', async () => {
    leadRow = {
      contactId: 'contact-1',
      contact: { name: null, whatsapp: '+5511999990000', phone: null, email: null },
      company: null,
    };

    const outcome = await whatsAppCadenceDispatcher.dispatch(
      makeTouch('Olá {{contact_name | default: "Prezado(a)"}}, tudo bem?'),
      makeRun(),
    );

    expect(outcome.result).toBe('sent');
    expect(sendWhatsAppMessage).toHaveBeenCalledWith(
      'org-1',
      '+5511999990000',
      'Olá Prezado(a), tudo bem?\n\nPara não receber mais mensagens como esta, responda SAIR.',
      undefined,
      { leadId: 'lead-1', enforceBusinessWindow: true, requireOptInConsent: true },
    );
  });

  it('E-mail: renderiza placeholders no assunto e no corpo antes do split subject/body', async () => {
    const outcome = await emailCadenceDispatcher.dispatch(
      makeTouch(
        'Assunto: Proposta — {{company_name}}\n\nOlá {{contact_name}}, segue a proposta.',
        'email',
      ),
      makeRun(),
    );

    expect(outcome.result).toBe('sent');
    expect(sendEmail).toHaveBeenCalledWith({
      to: 'maria@acme.com',
      // splitSubjectAndBody usa a 1ª linha verbatim como assunto (comportamento pré-existente:
      // os playbooks prefixam com "Assunto:" literal — não alterado nesta reconciliação).
      subject: 'Assunto: Proposta — Acme',
      text: 'Olá Maria Silva, segue a proposta.\n\n--\nPara não receber mais e-mails como este, responda esta mensagem com "SAIR" ou "descadastrar".',
    });
  });

  // DEBT-0010 — nenhuma mensagem outbound de cadência sai sem instrução de opt-out; as
  // palavras usadas são as que `isOptOutKeyword` reconhece na réplica do lead.
  it('DEBT-0010: WhatsApp sempre envia com instrução de opt-out (SAIR)', async () => {
    const outcome = await whatsAppCadenceDispatcher.dispatch(
      makeTouch('Lembrete gentil.'),
      makeRun(),
    );

    expect(outcome.result).toBe('sent');
    const body = sendWhatsAppMessage.mock.calls[0][2] as string;
    expect(body).toContain('responda SAIR');
  });

  it('DEBT-0010: e-mail sempre envia com instrução de opt-out processável por isOptOutKeyword', async () => {
    const outcome = await emailCadenceDispatcher.dispatch(
      makeTouch('Assunto: Oi\n\nCorpo.', 'email'),
      makeRun(),
    );

    expect(outcome.result).toBe('sent');
    const sent = sendEmail.mock.calls[0][0] as { text: string };
    expect(sent.text).toContain('SAIR');
    expect(sent.text).toContain('descadastrar');
  });

  it('E-mail: meeting_url/meeting_time são preenchidos a partir do CadenceCalendarEvent agendado', async () => {
    calendarEventRow = {
      meetUrl: 'https://meet.google.com/abc-defg-hij',
      scheduledStart: new Date('2026-11-15T14:30:00Z'),
    };

    const outcome = await emailCadenceDispatcher.dispatch(
      makeTouch(
        'Assunto: Confirmação\n\nOlá {{contact_name}}, nos vemos em {{meeting_time}}: {{meeting_url}}',
        'email',
      ),
      makeRun(),
    );

    expect(outcome.result).toBe('sent');
    const sent = sendEmail.mock.calls[0][0] as { subject: string; text: string };
    expect(sent.text).toContain('https://meet.google.com/abc-defg-hij');
    expect(sent.text).not.toContain('{{');
    expect(sent.text).toContain('Maria Silva');
  });

  it('E-mail: booking_link é resolvido a partir do PublicBookingLink da organização', async () => {
    bookingLinkRow = {
      slug: 'demo-comercial-30min',
    };

    const outcome = await emailCadenceDispatcher.dispatch(
      makeTouch(
        'Assunto: Agende uma demonstração\n\nOlá {{contact_name}}, acesse: {{booking_link}}',
        'email',
      ),
      makeRun(),
    );

    expect(outcome.result).toBe('sent');
    const sent = sendEmail.mock.calls[0][0] as { subject: string; text: string };
    expect(sent.text).toContain('/book/demo-comercial-30min');
    expect(sent.text).not.toContain('{{booking_link}}');
  });

  it('E-mail: booking_link usa fallback seguro | default: quando não há link configurado', async () => {
    bookingLinkRow = null;

    const outcome = await emailCadenceDispatcher.dispatch(
      makeTouch(
        'Assunto: Convite\n\nOlá {{contact_name}}, link: {{booking_link | default: "https://app.birthub360.com.br"}}',
        'email',
      ),
      makeRun(),
    );

    expect(outcome.result).toBe('sent');
    const sent = sendEmail.mock.calls[0][0] as { subject: string; text: string };
    expect(sent.text).toContain('https://app.birthub360.com.br');
  });
});

describe('F1 (67 Teca → 44 Lola) — passada final de sanitização no dispatcher', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    checkOptOutStatus.mockResolvedValue({
      blocked: false,
      allowed: true,
      code: null,
      reason: null,
    });
    sendWhatsAppMessage.mockResolvedValue({});
    sendEmail.mockResolvedValue({ messageId: 'msg-1' });
    syncActivityToBitrix.mockResolvedValue(undefined);
    activityCreate.mockResolvedValue({});
    timelineCreate.mockResolvedValue({});
    leadRow = {
      contactId: 'contact-1',
      contact: {
        name: 'Maria Silva',
        whatsapp: '+5511999990000',
        phone: null,
        email: 'maria@acme.com',
      },
      company: { tradeName: 'Acme', legalName: 'Acme LTDA' },
    };
    calendarEventRow = null;
    bookingLinkRow = null;
  });

  it('WhatsApp: CPF literal no template é redigido no envio e o mesmo texto vai para Activity/Timeline/Bitrix', async () => {
    const outcome = await whatsAppCadenceDispatcher.dispatch(
      makeTouch('Olá {{contact_name}}, confirmo o CPF 123.456.789-01 no cadastro.'),
      makeRun(),
    );

    expect(outcome.result).toBe('sent');
    const sentBody = sendWhatsAppMessage.mock.calls[0][2] as string;
    expect(sentBody).toContain('[CPF_REDACTED]');
    expect(sentBody).not.toContain('123.456.789-01');
    expect(sentBody).toContain('responda SAIR');

    const activity = activityCreate.mock.calls[0][0] as { data: { observations: string } };
    expect(activity.data.observations).toContain(sentBody);
    expect(activity.data.observations).not.toContain('123.456.789-01');

    const timeline = timelineCreate.mock.calls[0][0] as { data: { description: string } };
    expect(timeline.data.description).not.toContain('123.456.789-01');

    const bitrix = syncActivityToBitrix.mock.calls[0][2] as { description: string };
    expect(bitrix.description).toBe(sentBody);
  });

  it('WhatsApp: dado clínico (prontuario:) bloqueia o toque sem envio nem persistência', async () => {
    const outcome = await whatsAppCadenceDispatcher.dispatch(
      makeTouch('Segue prontuario: ABC-123 para conferência.'),
      makeRun(),
    );

    expect(outcome.result).toBe('failed');
    expect(outcome.error).toContain('[TEMPLATE_PII_BLOQUEADO]');
    expect(sendWhatsAppMessage).not.toHaveBeenCalled();
    expect(activityCreate).not.toHaveBeenCalled();
    expect(timelineCreate).not.toHaveBeenCalled();
    expect(syncActivityToBitrix).not.toHaveBeenCalled();
  });

  it('E-mail: PII no assunto é redigida e o corpo limpo fica intacto', async () => {
    const outcome = await emailCadenceDispatcher.dispatch(
      makeTouch(
        'Assunto: CPF 123.456.789-01 confirmado\n\nOlá {{contact_name}}, tudo certo.',
        'email',
      ),
      makeRun(),
    );

    expect(outcome.result).toBe('sent');
    const sent = sendEmail.mock.calls[0][0] as { subject: string; text: string };
    expect(sent.subject).toContain('[CPF_REDACTED]');
    expect(sent.subject).not.toContain('123.456.789-01');
    expect(sent.text).toContain('Olá Maria Silva, tudo certo.');
    expect(sent.text).toContain('SAIR');
  });

  it('E-mail: bloqueio no corpo bloqueia o toque inteiro, sem envio', async () => {
    const outcome = await emailCadenceDispatcher.dispatch(
      makeTouch('Assunto: Conferência\n\nSegue prontuario: ABC-123.', 'email'),
      makeRun(),
    );

    expect(outcome.result).toBe('failed');
    expect(outcome.error).toContain('[TEMPLATE_PII_BLOQUEADO]');
    expect(sendEmail).not.toHaveBeenCalled();
    expect(activityCreate).not.toHaveBeenCalled();
  });

  it('Template limpo com {{contact_name}} mantém comportamento atual (saudação + opt-out)', async () => {
    const outcome = await whatsAppCadenceDispatcher.dispatch(
      makeTouch('Olá {{contact_name}}, tudo bem?'),
      makeRun(),
    );

    expect(outcome.result).toBe('sent');
    expect(sendWhatsAppMessage.mock.calls[0][2]).toBe(
      'Olá Maria Silva, tudo bem?\n\nPara não receber mais mensagens como esta, responda SAIR.',
    );
  });

  it('Log de redação contém só categorias, nunca o valor redigido', async () => {
    await whatsAppCadenceDispatcher.dispatch(
      makeTouch('Confirmo o CPF 123.456.789-01 no cadastro.'),
      makeRun(),
    );

    const redactionLogs = loggerWarn.mock.calls.filter(
      (call) => (call[0] as { redactedPiiCategories?: string[] })?.redactedPiiCategories,
    );
    expect(redactionLogs.length).toBeGreaterThan(0);
    expect(
      (redactionLogs[0][0] as { redactedPiiCategories: string[] }).redactedPiiCategories,
    ).toContain('cpf');
    expect(JSON.stringify(loggerWarn.mock.calls)).not.toContain('123.456.789-01');
  });
});
