import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { sendEmailMock, MailerNotConfiguredError, logger } = vi.hoisted(() => {
  class MailerNotConfiguredError extends Error {}
  return {
    sendEmailMock: vi.fn(),
    MailerNotConfiguredError,
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  };
});

vi.mock('../../../lib/email/mailer.js', () => ({
  sendEmail: (...args: unknown[]) => sendEmailMock(...args),
  MailerNotConfiguredError,
}));

vi.mock('../../../config/env.js', () => ({
  env: {
    LANDING_LEAD_CONFIRMATION_EMAIL_ENABLED: false,
    PUBLIC_BASE_URL: '',
  },
}));

vi.mock('../../../lib/logger.js', () => ({ logger }));

import { sendLandingLeadConfirmationEmail } from '../publicLead.confirmationEmail.js';
import { hashClientIp } from '../publicLead.ipHash.js';

describe('FIX-LEADS-53 confirmação/hash com artefato de cópia', () => {
  const prevConfirmEnabled = process.env.LANDING_LEAD_CONFIRMATION_EMAIL_ENABLED;
  const prevPublicBaseUrl = process.env.PUBLIC_BASE_URL;

  beforeEach(() => {
    sendEmailMock.mockReset();
    logger.info.mockReset();
    logger.warn.mockReset();
    logger.error.mockReset();
    delete process.env.LANDING_LEAD_CONFIRMATION_EMAIL_ENABLED;
    delete process.env.PUBLIC_BASE_URL;
  });

  afterEach(() => {
    if (prevConfirmEnabled === undefined)
      delete process.env.LANDING_LEAD_CONFIRMATION_EMAIL_ENABLED;
    else process.env.LANDING_LEAD_CONFIRMATION_EMAIL_ENABLED = prevConfirmEnabled;
    if (prevPublicBaseUrl === undefined) delete process.env.PUBLIC_BASE_URL;
    else process.env.PUBLIC_BASE_URL = prevPublicBaseUrl;
  });

  it('flag/base/e-mail em variante ligam e enviam limpos', async () => {
    process.env.LANDING_LEAD_CONFIRMATION_EMAIL_ENABLED = 'ｔｒｕｅ\u200b';
    process.env.PUBLIC_BASE_URL = 'ｈｔｔｐｓ：／／ｂｉｒｔｈｈｕｂ．ｅｘａｍｐｌｅ／\ufeff';
    sendEmailMock.mockResolvedValue(undefined);

    await sendLandingLeadConfirmationEmail('Ｔｉｔｕｌａｒ＠Ｅｍｐｒｅｓａ．ｃｏｍ．ｂｒ\u200b');

    expect(sendEmailMock).toHaveBeenCalledTimes(1);
    const payload = sendEmailMock.mock.calls[0]?.[0] as { to: string; text: string };
    expect(payload.to).toBe('titular@empresa.com.br');
    expect(payload.text).toContain('https://birthhub.example/privacy');
  });

  it('flag só-invisível segue desligada e base só-invisível cai no caminho relativo', async () => {
    process.env.LANDING_LEAD_CONFIRMATION_EMAIL_ENABLED = '\u200b\ufeff';
    await sendLandingLeadConfirmationEmail('titular@empresa.com.br');
    expect(sendEmailMock).not.toHaveBeenCalled();

    process.env.LANDING_LEAD_CONFIRMATION_EMAIL_ENABLED = 'true';
    process.env.PUBLIC_BASE_URL = '\u200b\ufeff';
    sendEmailMock.mockResolvedValue(undefined);
    await sendLandingLeadConfirmationEmail('titular@empresa.com.br');
    const payload = sendEmailMock.mock.calls[0]?.[0] as { text: string };
    expect(payload.text).toContain('Política de Privacidade: /privacy');
  });

  it('destinatário só-invisível não tenta enviar', async () => {
    process.env.LANDING_LEAD_CONFIRMATION_EMAIL_ENABLED = 'true';
    await sendLandingLeadConfirmationEmail('\u200b\ufeff');
    expect(sendEmailMock).not.toHaveBeenCalled();
  });

  it('hash do IP casa a forma limpa e segredo só-invisível vale como ausente', () => {
    const secret = 'fixture-salt-for-hmac-unit-tests-only';
    const hashed = hashClientIp('200.201.202.203', secret);
    expect(hashClientIp('２００．２０１．２０２．２０３\u200b', secret)).toBe(hashed);
    expect(hashClientIp('200.201.202.203', `${secret}\u200b`)).toBe(hashed);
    expect(hashClientIp('\u200b\ufeff', secret)).toBeNull();
    expect(hashClientIp('200.201.202.203', '\u200b\ufeff')).toBeNull();
  });
});
