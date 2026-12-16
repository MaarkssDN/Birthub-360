import { beforeEach, describe, expect, it, vi } from 'vitest';
import { startCadenceRun } from '../domain/cadence.js';

const sendEmail = vi.fn();
let leadRow: Record<string, unknown> | null;

vi.mock('../../../lib/prisma.js', () => ({
  prisma: {
    lead: { findFirst: vi.fn(async () => leadRow) },
    cadenceCalendarEvent: { findFirst: vi.fn(async () => null) },
    publicBookingLink: { findFirst: vi.fn(async () => null) },
    activity: { create: vi.fn(async () => ({})) },
    timelineEvent: { create: vi.fn(async () => ({})) },
  },
}));
vi.mock('../../../lib/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));
vi.mock('../../../lib/email/mailer.js', () => ({
  sendEmail: (...args: unknown[]) => sendEmail(...args),
  MailerNotConfiguredError: class MailerNotConfiguredError extends Error {},
}));
vi.mock('../../integrations/whatsapp/whatsapp.service.js', () => ({
  sendWhatsAppMessage: vi.fn(async () => true),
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
    vi.clearAllMocks();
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
});
