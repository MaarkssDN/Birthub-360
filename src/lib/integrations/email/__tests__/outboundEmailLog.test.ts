import { beforeEach, describe, expect, it, vi } from 'vitest';

const findUnique = vi.fn();
const create = vi.fn();
const leadFindFirst = vi.fn();

vi.mock('../../../prisma.js', () => ({
  prisma: {
    emailMessage: {
      findUnique: (...a: unknown[]) => findUnique(...a),
      create: (...a: unknown[]) => create(...a),
    },
    lead: { findFirst: (...a: unknown[]) => leadFindFirst(...a) },
  },
}));

vi.mock('../../../async-context.js', () => ({
  requestContext: { run: async (_s: unknown, fn: () => unknown) => fn() },
}));

vi.mock('../../../logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

vi.mock('../leadByEmail.js', () => ({
  findOpenLeadByEmail: vi.fn(),
}));

const sendEmailMock = vi.fn();
vi.mock('../../../email/mailer.js', () => ({
  sendEmail: (...a: unknown[]) => sendEmailMock(...a),
}));

const recordDeadLetterMock = vi.fn();
vi.mock('../../../queue/deadLetter.js', () => ({
  recordDeadLetter: (...a: unknown[]) => recordDeadLetterMock(...a),
}));

vi.mock('../../../../config/env.js', () => ({
  env: { SMTP_FROM: 'vendas@empresa.com', SMTP_USER: undefined },
}));

import { findOpenLeadByEmail } from '../leadByEmail.js';
import { recordOutboundEmailMessage, recordSentEmailBestEffort } from '../outboundEmailLog.js';
import { recordOutboundEmailMessage, sendEmailAndRecordCrmMessage } from '../outboundEmailLog.js';

const findOpenLeadMock = vi.mocked(findOpenLeadByEmail);

const BASE = {
  organizationId: 'org-1',
  providerMessageId: 'smtp-msg-1',
  fromEmail: 'vendas@empresa.com',
  toEmail: 'lead@exemplo.com',
  subject: 'Proposta comercial',
  body: 'Segue a proposta em anexo.',
};

describe('recordOutboundEmailMessage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    findOpenLeadMock.mockResolvedValue(null);
  });

  it('grava EmailMessage outbound com dados normalizados', async () => {
    findUnique.mockResolvedValue(null);
    create.mockResolvedValue({ id: 'em-1' });
    leadFindFirst.mockResolvedValue({ id: 'lead-1' });

    const outcome = await recordOutboundEmailMessage({ ...BASE, leadId: 'lead-1' });
    expect(outcome).toBe('recorded');
    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        organizationId: 'org-1',
        providerMessageId: 'smtp-msg-1',
        direction: 'outbound',
        fromEmail: 'vendas@empresa.com',
        toEmail: 'lead@exemplo.com',
        subject: 'Proposta comercial',
        leadId: 'lead-1',
      }),
    });
  });

  it('retorna duplicate sem regravar quando providerMessageId já existe', async () => {
    findUnique.mockResolvedValue({ id: 'em-existing' });
    const outcome = await recordOutboundEmailMessage(BASE);
    expect(outcome).toBe('duplicate');
    // Regressão PR #906: a chave composta precisa dos dois campos.
    expect(findUnique).toHaveBeenCalledWith({
      where: {
        organizationId_providerMessageId: {
          organizationId: 'org-1',
          providerMessageId: 'smtp-msg-1',
        },
      },
      select: { id: true },
    });
    expect(create).not.toHaveBeenCalled();
  });

  it('trata P2002 na corrida check→insert como duplicate', async () => {
    findUnique.mockResolvedValue(null);
    create.mockRejectedValue({ code: 'P2002' });
    const outcome = await recordOutboundEmailMessage(BASE);
    expect(outcome).toBe('duplicate');
  });

  it('resolve lead por e-mail do destinatário quando leadId ausente', async () => {
    findUnique.mockResolvedValue(null);
    create.mockResolvedValue({ id: 'em-2' });
    findOpenLeadMock.mockResolvedValue({ id: 'lead-by-email' });

    const outcome = await recordOutboundEmailMessage(BASE);
    expect(outcome).toBe('recorded');
    expect(findOpenLeadMock).toHaveBeenCalledWith('org-1', 'lead@exemplo.com');
    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({ leadId: 'lead-by-email' }),
    });
  });

  it('leadId de outra org não é aceito (defesa em profundidade)', async () => {
    findUnique.mockResolvedValue(null);
    create.mockResolvedValue({ id: 'em-3' });
    leadFindFirst.mockResolvedValue(null); // lead não pertence à org

    const outcome = await recordOutboundEmailMessage({ ...BASE, leadId: 'lead-de-outra-org' });
    expect(outcome).toBe('recorded');
    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({ leadId: null }),
    });
  });

  it('rejeita entrada inválida sem tocar no banco', async () => {
    expect(await recordOutboundEmailMessage({ ...BASE, providerMessageId: ' ' })).toBe('invalid');
    expect(await recordOutboundEmailMessage({ ...BASE, toEmail: '' })).toBe('invalid');
    expect(findUnique).not.toHaveBeenCalled();
  });

  it('normaliza Message-ID/In-Reply-To com colchetes para casar com o inbound', async () => {
    findUnique.mockResolvedValue(null);
    create.mockResolvedValue({ id: 'em-4' });
    const outcome = await recordOutboundEmailMessage({
      ...BASE,
      providerMessageId: '<smtp-msg-9@smtp.empresa.com>',
      inReplyTo: '<orig@exemplo.com>',
    });
    expect(outcome).toBe('recorded');
    expect(findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          organizationId_providerMessageId: {
            organizationId: 'org-1',
            providerMessageId: 'smtp-msg-9@smtp.empresa.com',
          },
        },
      }),
    );
    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        providerMessageId: 'smtp-msg-9@smtp.empresa.com',
        inReplyTo: 'orig@exemplo.com',
      }),
    });
  });
});

describe('recordSentEmailBestEffort (F1 — porta dos envios comerciais)', () => {
  const SENT = {
    organizationId: 'org-1',
    messageId: '<smtp-9@mailer>' as string | null,
    fallbackKey: 'cadence:run-1:2',
    fromEmail: 'vendas@empresa.com',
    toEmail: 'lead@exemplo.com',
    subject: 'Proposta',
    body: 'Corpo',
    leadId: 'lead-1',
  };

  beforeEach(() => {
    vi.clearAllMocks();
    findOpenLeadMock.mockResolvedValue(null);
    findUnique.mockResolvedValue(null);
    create.mockResolvedValue({ id: 'em-9' });
    leadFindFirst.mockResolvedValue({ id: 'lead-1' });
  });

  it('usa o Message-ID real do SMTP como providerMessageId', async () => {
    expect(await recordSentEmailBestEffort(SENT)).toBe('recorded');
    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({ providerMessageId: '<smtp-9@mailer>', leadId: 'lead-1' }),
    });
  });

  it('sem Message-ID usa a chave determinística do disparo (retry não duplica)', async () => {
    expect(await recordSentEmailBestEffort({ ...SENT, messageId: null })).toBe('recorded');
    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({ providerMessageId: 'cadence:run-1:2' }),
    });
  });

  it('sem organização ou sem remetente retorna skipped sem tocar no banco', async () => {
    expect(await recordSentEmailBestEffort({ ...SENT, organizationId: null })).toBe('skipped');
    expect(await recordSentEmailBestEffort({ ...SENT, fromEmail: null })).toBe('skipped');
    expect(create).not.toHaveBeenCalled();
  });

  it('falha de trilha retorna failed e nunca lança (e-mail já saiu)', async () => {
    create.mockRejectedValue(new Error('db down'));
    expect(await recordSentEmailBestEffort(SENT)).toBe('failed');
  });
});

describe('recordSentEmailBestEffort (F1 — porta dos envios comerciais)', () => {
  const SENT = {
    organizationId: 'org-1',
    messageId: '<smtp-9@mailer>' as string | null,
    fallbackKey: 'cadence:run-1:2',
    fromEmail: 'vendas@empresa.com',
    toEmail: 'lead@exemplo.com',
    subject: 'Proposta',
    body: 'Corpo',
    leadId: 'lead-1',
  };

  beforeEach(() => {
    vi.clearAllMocks();
    findOpenLeadMock.mockResolvedValue(null);
    findUnique.mockResolvedValue(null);
    create.mockResolvedValue({ id: 'em-9' });
    leadFindFirst.mockResolvedValue({ id: 'lead-1' });
  });

  it('usa o Message-ID real do SMTP como providerMessageId', async () => {
    expect(await recordSentEmailBestEffort(SENT)).toBe('recorded');
    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({ providerMessageId: '<smtp-9@mailer>', leadId: 'lead-1' }),
    });
  });

  it('sem Message-ID usa a chave determinística do disparo (retry não duplica)', async () => {
    expect(await recordSentEmailBestEffort({ ...SENT, messageId: null })).toBe('recorded');
    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({ providerMessageId: 'cadence:run-1:2' }),
    });
  });

  it('sem organização ou sem remetente retorna skipped sem tocar no banco', async () => {
    expect(await recordSentEmailBestEffort({ ...SENT, organizationId: null })).toBe('skipped');
    expect(await recordSentEmailBestEffort({ ...SENT, fromEmail: null })).toBe('skipped');
    expect(create).not.toHaveBeenCalled();
  });

  it('falha de trilha retorna failed e nunca lança (e-mail já saiu)', async () => {
    create.mockRejectedValue(new Error('db down'));
    expect(await recordSentEmailBestEffort(SENT)).toBe('failed');
describe('sendEmailAndRecordCrmMessage', () => {
    recordDeadLetterMock.mockResolvedValue(undefined);
  it('recusa organizationId vazio ANTES de enviar via SMTP', async () => {
    await expect(
      sendEmailAndRecordCrmMessage({
        organizationId: ' ',
        to: 'lead@exemplo.com',
        subject: 'Oi',
        text: 'corpo',
      }),
    ).rejects.toThrow(/organizationId/);
    expect(sendEmailMock).not.toHaveBeenCalled();
  it('envia e persiste outbound com o Message-ID do transporte', async () => {
    sendEmailMock.mockResolvedValue({ messageId: 'smtp-msg-9' });
    const result = await sendEmailAndRecordCrmMessage({
      organizationId: 'org-1',
      to: 'lead@exemplo.com',
      subject: 'Proposta',
      text: 'Segue a proposta.',
    expect(result.messageId).toBe('smtp-msg-9');
      data: expect.objectContaining({
        organizationId: 'org-1',
        providerMessageId: 'smtp-msg-9',
        direction: 'outbound',
        fromEmail: 'vendas@empresa.com',
        toEmail: 'lead@exemplo.com',
      }),
    expect(recordDeadLetterMock).not.toHaveBeenCalled();
  it('falha de persistência após envio vai para dead-letter sem relançar', async () => {
    sendEmailMock.mockResolvedValue({ messageId: 'smtp-msg-10' });
    findUnique.mockRejectedValue(new Error('db down'));
    const result = await sendEmailAndRecordCrmMessage({
      organizationId: 'org-1',
      to: 'lead@exemplo.com',
      subject: 'Proposta',
      text: 'Segue a proposta.',
    expect(result.messageId).toBe('smtp-msg-10');
    expect(recordDeadLetterMock).toHaveBeenCalledWith(
      expect.objectContaining({ queue: 'email-outbound-log', organizationId: 'org-1' }),
    );
  });
});
