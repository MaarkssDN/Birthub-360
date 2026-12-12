import { test, expect } from '@playwright/test';
import {
  deleteMessagesTo,
  extractFirstUrl,
  waitForMailpit,
  waitForMessageTo,
} from '../helpers/mailpit';
import { signUp, uniqueTestEmail, E2E_PASSWORD } from './helpers';

// Jornada real de reset de senha via Mailpit (Blueprint 45, Onda 0A):
// solicita o reset, lê o link da mensagem capturada, redefine pela tela
// /reset-password e prova login com a nova senha (e rejeição da antiga).
// Requer o serviço Mailpit + SMTP_* no step de E2E (ver workflows).

const NEW_PASSWORD = 'NovaSenhaMailpit!2026';

test.describe('Reset de senha via Mailpit', () => {
  test('link do Mailpit redefine a senha e o login passa a usar a nova', async ({
    page,
    context,
  }) => {
    await waitForMailpit();
    const email = uniqueTestEmail('mailpit-reset');
    try {
      await signUp(page, { email });
      await context.clearCookies();

      await page.goto('/login');
      const request = await page.evaluate(async (userEmail) => {
        const response = await fetch('/api/auth/request-password-reset', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ email: userEmail, redirectTo: '/reset-password' }),
        });
        return { status: response.status, ok: response.ok };
      }, email);
      expect(request.ok, `request-password-reset deve ser aceito (HTTP ${request.status})`).toBe(
        true,
      );

      const message = await waitForMessageTo(email);
      expect(message.Subject).toContain('Redefinição de senha');
      const link = new URL(extractFirstUrl(message.Text));
      const current = new URL(page.url());
      link.protocol = current.protocol;
      link.host = current.host;

      await page.goto(link.toString());
      await page.locator('#reset-new-password').fill(NEW_PASSWORD);
      await page.locator('#reset-confirm-password').fill(NEW_PASSWORD);
      await page.getByRole('button', { name: /^Redefinir Senha$/ }).click();
      await expect(page.getByText(/Senha redefinida com sucesso/)).toBeVisible({
        timeout: 15_000,
      });
      await page.getByRole('button', { name: /^Ir para o login$/ }).click();
      await expect(page).toHaveURL(/\/login/, { timeout: 15_000 });

      // Senha antiga não autentica mais.
      await page.getByPlaceholder('nome@empresa.com.br', { exact: true }).fill(email);
      await page.getByPlaceholder('••••••••').fill(E2E_PASSWORD);
      const oldSigninPromise = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === '/api/auth/sign-in/email' &&
          response.request().method() === 'POST',
      );
      await page.getByRole('button', { name: /^Entrar na Plataforma$/ }).click();
      expect((await oldSigninPromise).status()).toBe(401);

      // Nova senha autentica de verdade.
      await page.getByPlaceholder('••••••••').fill(NEW_PASSWORD);
      const newSigninPromise = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === '/api/auth/sign-in/email' &&
          response.request().method() === 'POST',
      );
      await page.getByRole('button', { name: /^Entrar na Plataforma$/ }).click();
      expect((await newSigninPromise).ok()).toBe(true);
      await expect(page).toHaveURL(/\/app/, { timeout: 15_000 });
    } finally {
      await deleteMessagesTo(email).catch(() => undefined);
    }
  });
});
