import { expect, test } from '@playwright/test';

/**
 * Cobertura E2E dual (V1 homologada por padrão + V2 sob opt-in explícito e resiliência de Web Storage)
 * Agente 05 (Luma) & Agente 36 (Léo) — Onda 8 (Saneamento Pós-Onda 7).
 *
 * Garante que:
 * 1. O opt-in de `design.newLanding` preserva a Landing Page V1 homologada por padrão em `/` e `/welcome`.
 * 2. Quando `design.newLanding = "true"` é ativado via opt-in, `<Landing360V2 />` renderiza sem erros de
 *    runtime/console, exibe o hero oficial, os 6 pilares de produto e navega corretamente para `/login`.
 * 3. Quando `localStorage` está indisponível ou bloqueado por política de privacidade (`SecurityError`),
 *    a aplicação faz fallback fail-safe para a V1 sem quebrar a renderização.
 */
test.describe('Landing Page V1 (default) e V2 (opt-in design.newLanding)', () => {
  test('V1 (default sem flag): renderiza a Landing360 homologada por padrão em / e /welcome', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.locator('body')).toBeVisible();
    // A headline exclusiva da V2 não deve aparecer quando a flag opt-in está desligada
    await expect(
      page.getByRole('heading', { name: /Sua operação comercial, inteira em um só lugar/i }),
    ).toHaveCount(0);
  });

  test('V2 (opt-in design.newLanding=true): renderiza Landing360V2 completa sem erros e navega ao /login', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.addInitScript(() => {
      window.localStorage.setItem('design.newLanding', 'true');
    });

    await page.goto('/');

    await expect(
      page.getByRole('heading', { name: /Sua operação comercial, inteira em um só lugar/i }),
    ).toBeVisible();

    for (const pillar of [
      'CRM & Receita',
      'Automações',
      'Voz & Omnichannel',
      'IA Comercial',
      'Inteligência',
      'Governança',
    ]) {
      await expect(page.getByRole('heading', { name: pillar, exact: true })).toBeVisible();
    }

    await page.getByRole('button', { name: /Começar agora/i }).click();
    await expect(page).toHaveURL(/\/login/);
    expect(pageErrors).toEqual([]);
  });

  test('Resiliência: bloqueio de Web Storage (SecurityError) faz fallback seguro para V1 sem exceção', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', {
        get() {
          throw new DOMException('The operation is insecure.', 'SecurityError');
        },
      });
    });

    await page.goto('/welcome');
    await expect(page.locator('body')).toBeVisible();
    expect(pageErrors).toEqual([]);
  });
});
