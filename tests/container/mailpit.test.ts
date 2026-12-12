import { afterAll, describe, expect, it } from 'vitest';
import {
  deleteMessagesTo,
  extractFirstUrl,
  uniqueRecipient,
  waitForMailpit,
  waitForMessageTo,
} from '../helpers/mailpit';
import {
  startMailpitTestcontainer,
  type EphemeralMailpitInstance,
} from '../helpers/mailpitTestcontainer';

// Primeiro teste de transporte SMTP real do repo (Blueprint 45, Onda 0A —
// Agente 02 Bento): sobe o Mailpit via testcontainers e envia com o
// `sendEmail()` de produção, sem nenhum mock de mailer/nodemailer.
// Opt-in como os demais testes de container: RUN_INFRA_TESTS=1.
const runContainerTests = process.env.RUN_INFRA_TESTS === '1';
const suite = runContainerTests ? describe : describe.skip;

suite('Mailpit — transporte SMTP real via sendEmail', () => {
  let mailpit: EphemeralMailpitInstance | undefined;
  const recipient = uniqueRecipient('mailpit-container');

  afterAll(async () => {
    if (mailpit) {
      process.env.MAILPIT_URL = mailpit.apiUrl;
      await deleteMessagesTo(recipient).catch(() => undefined);
      await mailpit.stop();
    }
  });

  it('entrega texto, HTML e ICS no Mailpit e a API devolve a mensagem', async () => {
    mailpit = await startMailpitTestcontainer();
    process.env.MAILPIT_URL = mailpit.apiUrl;
    await waitForMailpit();

    // O mailer lê o env na importação e cacheia o transporter: definir tudo
    // ANTES do import dinâmico. NODE_ENV/DATABASE_URL são exigidos pelo
    // schema de env; a URL é sintética e nunca é conectada neste teste.
    process.env.NODE_ENV = 'test';
    process.env.DATABASE_URL ??=
      'postgresql://prospector_app:ci_app_test_pass@localhost:5434/prospectordb_test?schema=public';
    process.env.SMTP_HOST = mailpit.smtpHost;
    process.env.SMTP_PORT = String(mailpit.smtpPort);
    process.env.SMTP_SECURE = 'false';
    process.env.SMTP_FROM = 'no-reply@example.test';
    delete process.env.SMTP_USER;
    delete process.env.SMTP_PASS;

    const { sendEmail } = await import('../../src/lib/email/mailer.js');
    const link = 'http://localhost:3000/verify?token=sintetico-mailpit';
    const result = await sendEmail({
      to: recipient,
      subject: 'Mailpit Onda 0A — prova de transporte',
      text: `Confirme pelo link: ${link}`,
      html: `<p>Confirme pelo link: <a href="${link}">confirmar</a></p>`,
      icalEvent: {
        filename: 'convite.ics',
        method: 'REQUEST',
        content: [
          'BEGIN:VCALENDAR',
          'VERSION:2.0',
          'PRODID:-//Birthub360//MailpitTest//PT-BR',
          'BEGIN:VEVENT',
          'UID:mailpit-onda0a@example.test',
          'DTSTAMP:20261211T120000Z',
          'DTSTART:20261212T120000Z',
          'DTEND:20261212T130000Z',
          'SUMMARY:Prova Mailpit',
          'END:VEVENT',
          'END:VCALENDAR',
        ].join('\r\n'),
      },
    });
    expect(result.messageId).toBeTruthy();

    const message = await waitForMessageTo(recipient);
    expect(message.To.map((address) => address.Address)).toContain(recipient);
    expect(message.Subject).toBe('Mailpit Onda 0A — prova de transporte');
    expect(extractFirstUrl(message.Text)).toBe(link);
    expect(message.HTML).toContain(link);
    const ics = message.Attachments.find((attachment) => attachment.FileName === 'convite.ics');
    expect(ics, 'anexo ICS deve chegar ao Mailpit').toBeTruthy();
    // Provado contra o binário oficial v1.34.1: o Mailpit reporta o ICS como
    // application/ics (o nodemailer monta text/calendar; a leitura normaliza).
    expect(ics?.ContentType).toMatch(/^(application\/ics|text\/calendar)/);
  }, 90_000);
});
