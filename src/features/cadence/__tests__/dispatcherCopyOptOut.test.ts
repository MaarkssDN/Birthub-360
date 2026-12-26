import { beforeEach, describe, expect, it, vi } from 'vitest';
import { startCadenceRun } from '../domain/cadence.js';

/**
 * FIX-CADENCIAS-39 — fronteira dos dispatchers reais (WhatsApp/e-mail/voz) e do
 * resolver de sujeito com artefato de cópia (fullwidth/zero-width/BOM).
 *
 * Antes: tenant/lead do run iam crus às consultas — lead real "não encontrado",
 * contactId nulo e a checagem de opt-out do dispatcher era PULADA; contactId/
 * telefone/e-mail gravados na variante iam crus ao interceptor/provedor (registro
 * existia, nunca casava); template só-invisível passava no `trim()` e o lead
 * recebia só o sufixo de opt-out. Consentimento R626-2: sem bypass em nenhum
 * caminho de envio — variante casa a forma limpa, só-invisível não envia.
 */

const sendEmail = vi.fn(async () => ({ messageId: 'msg-1' }));
const sendWhatsAppMessage = vi.fn(async () => true);
const checkOptOutStatus = vi.fn(async () => ({ blocked: false }));
const leadFindFirst = vi.fn();
let leadRow: Record<string, unknown> | null;

vi.mock('../../../lib/prisma.js', () => ({
  prisma: {
    lead: {
      findFirst: (...args: unknown[]) => {
        leadFindFirst(...args);
        return Promise.resolve(leadRow);
      },
    },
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
  checkOptOutStatus: (...args: unknown[]) => checkOptOutStatus(...(args as [])),
}));

import {
  buildVoiceCadenceDispatcher,
  emailCadenceDispatcher,
  whatsAppCadenceDispatcher,
} from '../infra/dispatchers/CadenceDispatchers.js';
import { prismaLeadSubjectResolver } from '../infra/PrismaLeadSubjectResolver.js';

function makeRun(organizationId: string, leadId: string) {
  return startCadenceRun({
    id: 'run-copy',
    organizationId,
    leadId,
    sequenceId: 'seq-1',
    startedAt: new Date('2026-12-16T12:00:00Z'),
  });
}

describe('FIX-CADENCIAS-39 — dispatchers reais com artefato de cópia', () => {
  beforeEach(() => {
    vi.clearAllMocks(); sendEmail.mockResolvedValue({ messageId: 'msg-1' });
    checkOptOutStatus.mockResolvedValue({ blocked: false });
    leadRow = {
      contactId: 'contact-1',
      owner: null,
      contact: {
        name: 'Lead',
        email: 'lead@empresa.com',
        whatsapp: '11987654321',
        phone: null,
      },
      company: null,
      customFields: null,
    };
  });

  it('tenant/lead copiados consultam a forma limpa e a checagem de opt-out roda', async () => {
    const run = makeRun('ｏｒｇ-１\uFEFF', 'ｌｅａｄ-１\u200B');
    const result = await whatsAppCadenceDispatcher.dispatch(
      { order: 1, channel: 'whatsapp', delayHoursFromPrevious: 0, templateRef: 'Olá' },
      run,
    );
    expect(result.result).toBe('sent');
    expect(leadFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: 'lead-1', organizationId: 'org-1' }),
      }),
    );
    expect(checkOptOutStatus).toHaveBeenCalledWith('contact-1', 'whatsapp', 'org-1');
    expect(sendWhatsAppMessage).toHaveBeenCalledWith(
      'org-1',
      '11987654321',
      expect.stringContaining('Olá'),
      undefined,
      expect.objectContaining({ leadId: 'lead-1' }),
    );
  });

  it('contactId/telefone/e-mail gravados na variante casam a forma limpa; só-invisível não envia', async () => {
    leadRow = {
      contactId: 'ｃｏｎｔａｃｔ-１\u200B',
      owner: null,
      contact: {
        name: 'Lead',
        email: 'ｌｅａｄ＠ｅｍｐｒｅｓａ．ｃｏｍ',
        whatsapp: '（１１） ９８７６５-４３２１',
        phone: null,
      },
      company: null,
      customFields: null,
    };
    const run = makeRun('org-1', 'lead-1');

    const wa = await whatsAppCadenceDispatcher.dispatch(
      { order: 1, channel: 'whatsapp', delayHoursFromPrevious: 0, templateRef: 'Olá' },
      run,
    );
    expect(wa.result).toBe('sent');
    expect(checkOptOutStatus).toHaveBeenCalledWith('contact-1', 'whatsapp', 'org-1');
    expect(sendWhatsAppMessage).toHaveBeenCalledWith(
      'org-1',
      '(11) 98765-4321',
      expect.any(String),
      undefined,
      expect.anything(),
    );

    sendEmail.mockResolvedValue({ messageId: 'msg-1' });
    const email = await emailCadenceDispatcher.dispatch(
      { order: 2, channel: 'email', delayHoursFromPrevious: 0, templateRef: 'Assunto\nCorpo' },
      run,
    );
    expect(email.result).toBe('sent');
    expect(sendEmail).toHaveBeenCalledWith(expect.objectContaining({ to: 'lead@empresa.com' }));

    // contactId só-invisível: opt-out não verificável — fail-closed, sem envio.
    leadRow = { ...(leadRow as object), contactId: '\u200B\uFEFF' };
    const blocked = await whatsAppCadenceDispatcher.dispatch(
      { order: 3, channel: 'whatsapp', delayHoursFromPrevious: 0, templateRef: 'Olá' },
      run,
    );
    expect(blocked.result).toBe('failed');
    expect(sendWhatsAppMessage).toHaveBeenCalledTimes(1);
  });

  it('template/tenant só-invisível não envia (nem só o sufixo de opt-out)', async () => {
    const run = makeRun('org-1', 'lead-1');
    const wa = await whatsAppCadenceDispatcher.dispatch(
      { order: 1, channel: 'whatsapp', delayHoursFromPrevious: 0, templateRef: '\u200B\uFEFF' },
      run,
    );
    expect(wa.result).toBe('failed');
    expect(sendWhatsAppMessage).not.toHaveBeenCalled();

    const ghost = await emailCadenceDispatcher.dispatch(
      { order: 1, channel: 'email', delayHoursFromPrevious: 0, templateRef: 'Assunto\nCorpo' },
      makeRun('\u200B\uFEFF', 'lead-1'),
    );
    expect(ghost.result).toBe('failed');
    expect(sendEmail).not.toHaveBeenCalled();
    expect(checkOptOutStatus).not.toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      '\u200B\uFEFF',
    );
  });

  it('voz: tenant/lead copiados ligam na forma limpa e callSid fullwidth casa o webhook', async () => {
    const callLead = vi.fn(async () => ({
      sessionId: 'ｓｅｓｓ-１',
      callSid: 'ｃａｌｌ-１\u200B',
      status: 'initiated',
    }));
    const dispatcher = buildVoiceCadenceDispatcher({ callLead });
    const result = await dispatcher.dispatch(
      { order: 1, channel: 'voice', delayHoursFromPrevious: 0 },
      makeRun('ｏｒｇ-１', 'ｌｅａｄ-１\uFEFF'),
    );
    expect(callLead).toHaveBeenCalledWith('org-1', 'lead-1', 'sdr');
    expect(result).toEqual({ result: 'pending', providerMessageId: 'call-1' });
  });

  it('resolver de sujeito: tenant/lead copiados acham o contato; e-mail/telefone/fuso limpos', async () => {
    leadRow = {
      customFields: { timezone: 'Ａｍｅｒｉｃａ／Ｓａｏ_Ｐａｕｌｏ' },
      contact: {
        email: 'ｌｅａｄ＠ｅｍｐｒｅｓａ．ｃｏｍ\u200B',
        whatsapp: '（１１） ９８７６５-４３２１',
        phone: null,
      },
      company: { state: null },
    };
    const subject = await prismaLeadSubjectResolver.resolve('ｏｒｇ-１\uFEFF', 'ｌｅａｄ-１');
    expect(leadFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: 'lead-1', organizationId: 'org-1' }),
      }),
    );
    expect(subject.leadId).toBe('lead-1');
    expect(subject.email).toBe('lead@empresa.com');
    expect(subject.phoneE164).toBe('+5511987654321');
    expect(subject.timeZone).toBe('America/Sao_Paulo');
  });
});
