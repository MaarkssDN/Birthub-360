import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';

/**
 * FIX-LEADS-52 — captura pública da landing com artefato de cópia
 * (fullwidth/invisível de PDF/planilha/página/autofill):
 *
 * 1. Payload completo na variante é aceito e o e-mail sai na forma limpa.
 * 2. Nome só-invisível é rejeitado (400), nenhum e-mail.
 * 3. Honeypot só-invisível não descarta lead real; preenchido de verdade
 *    segue descartado em silêncio.
 */

const { sendEmailMock, mockedEnv } = vi.hoisted(() => ({
  sendEmailMock: vi.fn(),
  mockedEnv: {
    LEAD_CAPTURE_EMAIL: 'comercial@birthhub360.com.br' as string | undefined,
    SMTP_FROM: undefined as string | undefined,
    SMTP_USER: undefined as string | undefined,
  },
}));

vi.mock('../../../../src/config/env.js', () => ({
  env: mockedEnv,
}));

vi.mock('../../../../src/lib/email/mailer.js', () => ({
  sendEmail: (...args: unknown[]) => sendEmailMock(...args),
  MailerNotConfiguredError: class MailerNotConfiguredError extends Error {},
}));

import { publicLeadCaptureRouter } from '../../../../src/features/landing/routes/leadCapture.routes';
import { errorHandler } from '../../../../src/shared/middlewares/errorHandler';

const app = express();
app.use(express.json());
app.use('/api/public', publicLeadCaptureRouter);
app.use(errorHandler);

const VALID_LEAD = {
  nome: 'Mariana Albuquerque',
  email: 'mariana@empresa.com.br',
  whatsapp: '(11) 99999-9999',
  equipe: '6 a 15',
  consent: true,
};

beforeEach(() => {
  sendEmailMock.mockReset();
  sendEmailMock.mockResolvedValue({ messageId: 'msg-1' });
  mockedEnv.LEAD_CAPTURE_EMAIL = 'comercial@birthhub360.com.br';
  delete mockedEnv.SMTP_FROM;
  delete mockedEnv.SMTP_USER;
});

describe('POST /api/public/lead-capture — artefato de cópia (FIX-LEADS-52)', () => {
  it('aceita payload fullwidth/invisível e envia o e-mail na forma limpa', async () => {
    const res = await request(app)
      .post('/api/public/lead-capture')
      .send({
        nome: 'Ｍａｒｉａｎａ\u200b Ａｌｂｕｑｕｅｒｑｕｅ',
        email: 'Ｍａｒｉａｎａ＠Ｅｍｐｒｅｓａ．ｃｏｍ．ｂｒ',
        whatsapp: '（１１） ９９９９９-９９９９',
        equipe: '６ ａ １５',
        empresa: 'Ｅｍｐｒｅｓａ\ufeff Ｘ',
        mensagem: 'Quero\u200b uma demonstração',
        consent: true,
      });
    expect(res.status).toBe(200);
    expect(sendEmailMock).toHaveBeenCalledTimes(1);
    const sent = sendEmailMock.mock.calls[0][0] as {
      to: string;
      subject: string;
      text: string;
    };
    expect(sent.subject).toContain('Mariana Albuquerque');
    expect(sent.text).toContain('Nome: Mariana Albuquerque');
    expect(sent.text).toContain('mariana@empresa.com.br');
    expect(sent.text).toContain('WhatsApp: 11999999999');
    expect(sent.text).toContain('Tamanho da equipe: 6 a 15');
    expect(sent.text).toContain('Empresa: Empresa X');
    expect(sent.text).toContain('Mensagem: Quero uma demonstração');
    expect(sent.text).not.toContain('\u200b');
    expect(sent.text).not.toContain('\ufeff');
  });

  it('rejeita nome só-invisível sem enviar e-mail', async () => {
    const res = await request(app)
      .post('/api/public/lead-capture')
      .send({ ...VALID_LEAD, nome: '\u200b\ufeff' });
    expect(res.status).toBe(400);
    expect(sendEmailMock).not.toHaveBeenCalled();
  });

  it('honeypot só-invisível não descarta lead real; preenchido descarta', async () => {
    const real = await request(app)
      .post('/api/public/lead-capture')
      .send({ ...VALID_LEAD, website: '\u200b\ufeff' });
    expect(real.status).toBe(200);
    expect(sendEmailMock).toHaveBeenCalledTimes(1);

    sendEmailMock.mockClear();
    const bot = await request(app)
      .post('/api/public/lead-capture')
      .send({ ...VALID_LEAD, website: 'http://spam.example' });
    expect(bot.status).toBe(200);
    expect(sendEmailMock).not.toHaveBeenCalled();
  });
});
