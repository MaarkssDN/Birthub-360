import { beforeEach, describe, expect, it, vi } from 'vitest';
import { startCadenceRun } from '../domain/cadence.js';

const sendEmail = vi.fn(async () => ({ messageId: 'msg-1' }));
const sendWhatsAppMessage = vi.fn(async () => true);
let leadRow: Record<string, unknown> | null;

vi.mock('../../../lib/prisma.js', () => ({
  prisma: {
    lead: { findFirst: vi.fn(async () => leadRow) },
    cadenceCalendarEvent: { findFirst: vi.fn(async () => null) },
    publicBookingLink: { findFirst: vi.fn(async () => null) },
    activity: { create: vi.fn(async () => ({})) },
    timelineEvent: { create: vi.fn(async () => ({})) },
    emailMessage: { create: vi.fn(async () => ({})) },
  },
}));
vi.mock('../../../lib/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));
vi.mock('../../../lib/email/mailer.js', () => ({
  sendEmail: (...args: unknown[]) => sendEmail(...args),
  MailerNotConfiguredError: class MailerNotConfiguredError extends Error {},
  effectiveFromEmail: () => 'remetente@exemplo.com',
}));
vi.mock('../../integrations/whatsapp/whatsapp.service.js', () => ({
  sendWhatsAppMessage: (...args: unknown[]) => sendWhatsAppMessage(...(args as [])),
}));
vi.mock('../../integrations/bitrix/service/outboundSync.js', () => ({
  syncActivityToBitrix: vi.fn(async () => undefined),
}));
vi.mock('../../../shared/services/optOutCheck.service.js', () => ({
  checkOptOutStatus: vi.fn(async () => ({ blocked: false })),
}));

import {
  buildVoiceCadenceDispatcher,
  emailCadenceDispatcher,
  whatsAppCadenceDispatcher,
} from '../infra/dispatchers/CadenceDispatchers.js';

const run = startCadenceRun({
  id: 'run-proof',
  organizationId: 'org-1',
  leadId: 'lead-1',
  sequenceId: 'seq-1',
  startedAt: new Date('2026-12-16T12:00:00Z'),
});

describe('Dispatchers de cadência — prova de envio', () => {
  beforeEach(() => {
    vi.clearAllMocks(); sendEmail.mockResolvedValue({ messageId: 'msg-1' });
    leadRow = { contactId: null, contact: { email: 'lead@empresa.com' } };
  });

  it('voz sem callSid/sessionId falha em vez de pending sem identificador (loop de re-despacho)', async () => {
    const dispatcher = buildVoiceCadenceDispatcher({
      callLead: vi.fn(async () => ({ sessionId: '', callSid: '', status: 'initiated' })),
    });
    const result = await dispatcher.dispatch(
      { order: 1, channel: 'voice', delayHoursFromPrevious: 0 },
      run,
    );
    expect(result.result).toBe('failed');
    expect(result.error).toContain('não comprovada');
  });

  it('voz com identificador segue pending para resolução via webhook', async () => {
    const dispatcher = buildVoiceCadenceDispatcher({
      callLead: vi.fn(async () => ({
        sessionId: 'sess-1',
        callSid: 'call-1',
        status: 'initiated',
      })),
    });
    const result = await dispatcher.dispatch(
      { order: 1, channel: 'voice', delayHoursFromPrevious: 0 },
      run,
    );
    expect(result).toEqual({ result: 'pending', providerMessageId: 'call-1' });
  });

  it('e-mail sem messageId do provedor não é sent', async () => {
    sendEmail.mockResolvedValue({});
    const result = await emailCadenceDispatcher.dispatch(
      { order: 1, channel: 'email', delayHoursFromPrevious: 0, templateRef: 'Assunto\nCorpo' },
      run,
    );
    expect(result.result).toBe('failed');
    expect(result.error).toContain('não comprovado');
  });

  it('identificador do provedor só-espaços não é prova (e-mail e voz)', async () => {
    sendEmail.mockResolvedValue({ messageId: '   ' });
    const email = await emailCadenceDispatcher.dispatch(
      { order: 1, channel: 'email', delayHoursFromPrevious: 0, templateRef: 'Assunto\nCorpo' },
      run,
    );
    expect(email.result).toBe('failed');
    expect(email.error).toContain('não comprovado');

    const fallback = buildVoiceCadenceDispatcher({
      callLead: vi.fn(async () => ({ sessionId: ' sess-2 ', callSid: '  ', status: 'initiated' })),
    });
    await expect(
      fallback.dispatch({ order: 1, channel: 'voice', delayHoursFromPrevious: 0 }, run),
    ).resolves.toEqual({ result: 'pending', providerMessageId: 'sess-2' });

    const blank = buildVoiceCadenceDispatcher({
      callLead: vi.fn(async () => ({ sessionId: ' ', callSid: '  ', status: 'initiated' })),
    });
    const failed = await blank.dispatch(
      { order: 1, channel: 'voice', delayHoursFromPrevious: 0 },
      run,
    );
    expect(failed.result).toBe('failed');
    expect(failed.error).toContain('não comprovada');
  });

  it('FIX-CADENCIAS-30: identificador só com invisível não é prova (e-mail e voz)', async () => {
    sendEmail.mockResolvedValue({ messageId: '\u200B\uFEFF' });
    const email = await emailCadenceDispatcher.dispatch(
      { order: 1, channel: 'email', delayHoursFromPrevious: 0, templateRef: 'Assunto\nCorpo' },
      run,
    );
    expect(email.result).toBe('failed');
    expect(email.error).toContain('não comprovado');

    const fallback = buildVoiceCadenceDispatcher({
      callLead: vi.fn(async () => ({
        sessionId: ' sess\u200B-2 ',
        callSid: '\u200B',
        status: 'initiated',
      })),
    });
    await expect(
      fallback.dispatch({ order: 1, channel: 'voice', delayHoursFromPrevious: 0 }, run),
    ).resolves.toEqual({ result: 'pending', providerMessageId: 'sess-2' });

    leadRow = {
      contactId: null,
      owner: '\u200B',
      contact: { name: 'Ana', whatsapp: '\u200B\uFEFF', phone: ' +5511999990000 ', email: null },
      company: { tradeName: '\u200B', legalName: 'Acme LTDA' },
    };
    const whats = await whatsAppCadenceDispatcher.dispatch(
      {
        order: 1,
        channel: 'whatsapp',
        delayHoursFromPrevious: 0,
        templateRef: 'Olá {{contact_name}} da {{company_name}}',
      },
      run,
    );
    expect(whats.result).toBe('sent');
    expect(sendWhatsAppMessage).toHaveBeenCalledWith(
      'org-1',
      '+5511999990000',
      expect.stringContaining('Olá Ana da Acme LTDA'),
      undefined,
      expect.anything(),
    );
  });

  it('WhatsApp com template que renderiza vazio falha sem enviar só o sufixo de opt-out', async () => {
    const result = await whatsAppCadenceDispatcher.dispatch(
      {
        order: 1,
        channel: 'whatsapp',
        delayHoursFromPrevious: 0,
        templateRef: '{{booking_link | default: ""}}',
      },
      run,
    );
    expect(result.result).toBe('failed');
    expect(result.error).toContain('renderizou vazio');
  });

  it('e-mail com assunto que renderiza vazio falha sem chamar o provedor', async () => {
    const result = await emailCadenceDispatcher.dispatch(
      {
        order: 1,
        channel: 'email',
        delayHoursFromPrevious: 0,
        templateRef: '{{booking_link | default: ""}}\n\nCorpo da mensagem.',
      },
      run,
    );
    expect(result.result).toBe('failed');
    expect(result.error).toContain('renderizou vazio');
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('e-mail com corpo que renderiza vazio falha sem chamar o provedor', async () => {
    const result = await emailCadenceDispatcher.dispatch(
      {
        order: 1,
        channel: 'email',
        delayHoursFromPrevious: 0,
        templateRef: 'Assunto válido\n\n{{booking_link | default: ""}}',
      },
      run,
    );
    expect(result.result).toBe('failed');
    expect(result.error).toContain('renderizou vazio');
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('whatsapp só-espaços cai para o phone e tradeName vazio para a razão social', async () => {
    leadRow = {
      contactId: null,
      owner: '  ',
      contact: { name: 'Ana', whatsapp: '  ', phone: ' +5511999990000 ', email: null },
      company: { tradeName: ' ', legalName: 'Acme LTDA' },
    };
    const result = await whatsAppCadenceDispatcher.dispatch(
      {
        order: 1,
        channel: 'whatsapp',
        delayHoursFromPrevious: 0,
        templateRef: 'Olá {{contact_name}} da {{company_name}}',
      },
      run,
    );
    expect(result.result).toBe('sent');
    expect(sendWhatsAppMessage).toHaveBeenCalledWith(
      'org-1',
      '+5511999990000',
      expect.stringContaining('Olá Ana da Acme LTDA'),
      undefined,
      expect.anything(),
    );
  });

  it('e-mail com bordas é aparado e e-mail só-espaços falha sem provedor', async () => {
    sendEmail.mockResolvedValue({ messageId: 'msg-1' });
    leadRow = { contactId: null, owner: null, contact: { email: ' lead@empresa.com ' } };
    const sent = await emailCadenceDispatcher.dispatch(
      { order: 1, channel: 'email', delayHoursFromPrevious: 0, templateRef: 'Assunto\nCorpo' },
      run,
    );
    expect(sent.result).toBe('sent');
    expect(sendEmail).toHaveBeenCalledWith(expect.objectContaining({ to: 'lead@empresa.com' }));

    sendEmail.mockClear();
    leadRow = { contactId: null, owner: null, contact: { email: '   ' } };
    const blank = await emailCadenceDispatcher.dispatch(
      { order: 1, channel: 'email', delayHoursFromPrevious: 0, templateRef: 'Assunto\nCorpo' },
      run,
    );
    expect(blank.result).toBe('failed');
    expect(blank.error).toContain('sem e-mail');
    expect(sendEmail).not.toHaveBeenCalled();
  });
});
