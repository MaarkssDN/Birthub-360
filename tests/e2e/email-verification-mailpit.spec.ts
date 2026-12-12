import { test, expect, type Page } from '@playwright/test';
import {
  deleteMessagesTo,
  extractFirstUrl,
  waitForMailpit,
  waitForMessageTo,
} from '../helpers/mailpit';
import { uniqueTestEmail, E2E_PASSWORD } from './helpers';

// Jornada real de verificação de e-mail via Mailpit (Blueprint 45, Onda 0A).
// Diferente dos demais specs, aqui ninguém marca emailVerified no banco:
// o link é lido da mensagem capturada pelo Mailpit e aberto no navegador.
// Requer o serviço Mailpit + SMTP_* no step de E2E (ver workflows); sem
// Mailpit alcançável o spec falha com causa clara, nunca skip silencioso.
// No CI, ALLOW_DEV_AUTH_BYPASS=true desliga requireEmailVerification, então
// o envio é disparado explicitamente via /api/auth/send-verification-email.

async function postAuth(page: Page, path: string, body: Record<string, unknown>) {
  return page.evaluate(
    async ({ path: requestPath, body: requestBody }) => {
      const response = await fetch(requestPath, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(requestBody),
      });
      return { status: response.status, ok: response.ok };
    },
    { path, body },
  );
}

test.describe('Verificação de e-mail via Mailpit', () => {
  test('cadastro recebe link no Mailpit e verifica a conta pelo link', async ({ page }) => {
    await waitForMailpit();
    const email = uniqueTestEmail('mailpit-verify');
    try {
      await page.goto('/login');
      const signup = await postAuth(page, '/api/auth/sign-up/email', {
        name: `E2E Mailpit ${email}`,
        email,
        password: E2E_PASSWORD,
        callbackURL: '/app',
      });
      expect(signup.ok, `sign-up deve ser aceito (HTTP ${signup.status})`).toBe(true);

      const send = await postAuth(page, '/api/auth/send-verification-email', {
        email,
        callbackURL: '/app',
      });
      expect(send.ok, `send-verification-email deve ser aceito (HTTP ${send.status})`).toBe(true);

      const message = await waitForMessageTo(email);
      expect(message.Subject).toContain('Confirme seu e-mail');
      const link = new URL(extractFirstUrl(message.Text));
      // O link nasce com BETTER_AUTH_URL; em porta efêmera local a origem
      // difere da do navegador. Reescreve só a origem, preserva path/token.
      const current = new URL(page.url());
      link.protocol = current.protocol;
      link.host = current.host;

      await page.goto(link.toString());
      await expect
        .poll(
          async () => {
            const session = await page.request.get('/api/auth/get-session');
            if (!session.ok()) return null;
            const data = await session.json().catch(() => null);
            return data?.user?.emailVerified === true ? data.user.email : null;
          },
          { timeout: 15_000 },
        )
        .toBe(email);
    } finally {
      await deleteMessagesTo(email).catch(() => undefined);
    }
  });
});
