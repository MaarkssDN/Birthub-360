import { beforeEach, describe, expect, it, vi } from 'vitest';

// FIX-CADENCIAS-43: o executor de ações aprovadas da IA enviava `send_email`
// e `send_sms` direto, sem consultar o opt-out centralizado na execução —
// STOP registrado depois da proposta/aprovação (ou só por e-mail/telefone)
// era ignorado e o disparo enfileirado saía mesmo assim (bypass R626-2).
// Payload copiado (fullwidth/invisível) também ia cru ao SMTP/webhook.

const sendEmailMock = vi.fn();
const { FakeMailerNotConfiguredError } = vi.hoisted(() => ({
  FakeMailerNotConfiguredError: class FakeMailerNotConfiguredError extends Error {},
}));
vi.mock('../../../../lib/email/mailer.js', () => ({
  effectiveFromEmail: () => 'remetente@birthub.test',
  sendEmail: (...a: unknown[]) => sendEmailMock(...a),
  MailerNotConfiguredError: FakeMailerNotConfiguredError,
}));

vi.mock('../../../../lib/prisma.js', () => ({
  prisma: {
    aIPendingAction: { update: vi.fn(async () => ({})) },
    lead: { findFirst: vi.fn(async () => null) },
  },
}));
vi.mock('../../../../lib/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock('../../../../shared/di/container.js', () => ({
  container: { resolve: () => undefined },
}));
vi.mock('../../../activities/services/activity.service.js', () => ({
  activityService: { create: vi.fn() },
}));
vi.mock('../../../notifications/notification.service.js', () => ({
  notificationService: { create: vi.fn() },
}));

const findMatchesMock = vi.fn();
vi.mock('../../../../shared/infra/PrismaOptOutRepository.js', () => ({
  prismaOptOutRepository: { findMatches: (...a: unknown[]) => findMatchesMock(...a) },
}));

const lookupMock = vi.fn();
vi.mock('../../../../lib/integrations/integrationSettings.repository.js', () => ({
  integrationSettingsRepository: { lookup: (...a: unknown[]) => lookupMock(...a) },
}));

const safeFetchMock = vi.fn();
vi.mock('../../../../shared/security/urlGuard.js', () => ({
  assertSafeExternalUrl: vi.fn(async () => undefined),
  safeFetch: (...a: unknown[]) => safeFetchMock(...a),
}));

import { executeAction } from '../aiPendingAction.service.js';

const record = (scope: string) => ({
  id: 'opt-1',
  organizationId: 'org-1',
  scope,
  leadId: 'lead-1',
  email: 'lead@empresa.com',
  phoneE164: '+5511999998888',
  originChannel: 'manual',
  reason: null,
  evidence: null,
  requestedBy: null,
  createdAt: new Date(),
});

describe('aiPendingAction — consentimento na execução (FIX-CADENCIAS-43)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    findMatchesMock.mockResolvedValue([]);
    sendEmailMock.mockResolvedValue(undefined);
    lookupMock.mockResolvedValue({
      state: 'configured',
      values: { webhookUrl: 'https://sms.example.com/hook' },
    });
    safeFetchMock.mockResolvedValue({ ok: true });
  });

  it('send_email com lead/e-mail copiados casa o opt-out de e-mail e não envia', async () => {
    findMatchesMock.mockResolvedValue([record('email')]);
    const result = await executeAction({
      id: 'act-1',
      action: 'send_email',
      organizationId: 'ｏｒｇ-１\ufeff',
      payload: {
        leadId: 'ｌｅａｄ-１\u200b',
        to: 'Ｌｅａｄ＠Ｅｍｐｒｅｓａ．ｃｏｍ',
        subject: 'Proposta',
        body: 'Olá!',
      },
    });
    expect(result).toEqual({ sent: false, reason: 'opt_out_blocked' });
    expect(findMatchesMock).toHaveBeenCalledWith('org-1', {
      leadId: 'lead-1',
      email: 'lead@empresa.com',
      phoneE164: null,
    });
    expect(sendEmailMock).not.toHaveBeenCalled();
  });

  it('send_email limpo sem opt-out envia na forma limpa', async () => {
    const result = await executeAction({
      id: 'act-2',
      action: 'send_email',
      organizationId: 'org-1',
      payload: {
        leadId: 'lead-1',
        to: 'Ｌｅａｄ＠Ｅｍｐｒｅｓａ．ｃｏｍ\u200b',
        subject: 'Proposta\u200b',
        body: 'Olá!\ufeff',
      },
    });
    expect(result).toEqual({ sent: true });
    expect(sendEmailMock).toHaveBeenCalledWith({
      to: 'Lead@Empresa.com',
      subject: 'Proposta',
      text: 'Olá!',
    });
  });

  it('send_sms com telefone copiado é bloqueado por opt-out de voz e não chama o webhook', async () => {
    findMatchesMock.mockResolvedValue([record('voice')]);
    const result = await executeAction({
      id: 'act-3',
      action: 'send_sms',
      organizationId: 'org-1',
      payload: { leadId: 'lead-1', recipient: '１１９９９９９８８８８\u200b', message: 'Olá!' },
    });
    expect(result).toEqual({ sent: false, reason: 'opt_out_blocked' });
    expect(lookupMock).not.toHaveBeenCalled();
    expect(safeFetchMock).not.toHaveBeenCalled();
  });

  it('send_sms limpo sem opt-out envia destinatário/mensagem na forma limpa', async () => {
    const result = await executeAction({
      id: 'act-4',
      action: 'send_sms',
      organizationId: 'org-1',
      payload: {
        leadId: 'ｌｅａｄ-１',
        recipient: '１１９９９９９８８８８',
        message: 'Olá!\u200b',
      },
    });
    expect(result).toEqual({ sent: true });
    const body = JSON.parse(safeFetchMock.mock.calls[0][1].body as string);
    expect(body).toEqual({ to: '11999998888', text: 'Olá!', leadId: 'lead-1' });
  });

  it('destinatário/mensagem só-invisível é recusado sem consultar nem enviar', async () => {
    const email = await executeAction({
      id: 'act-5',
      action: 'send_email',
      organizationId: 'org-1',
      payload: { to: '\u200b\ufeff', subject: 'Proposta', body: 'Olá!' },
    });
    const sms = await executeAction({
      id: 'act-6',
      action: 'send_sms',
      organizationId: 'org-1',
      payload: { recipient: '11999998888', message: '\u200b\ufeff' },
    });
    expect(email).toEqual({ sent: false, reason: 'unsupported_action' });
    expect(sms).toEqual({ sent: false, reason: 'unsupported_action' });
    expect(findMatchesMock).not.toHaveBeenCalled();
    expect(sendEmailMock).not.toHaveBeenCalled();
    expect(safeFetchMock).not.toHaveBeenCalled();
  });
});
