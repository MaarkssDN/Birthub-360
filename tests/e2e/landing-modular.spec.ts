import { test, expect } from '@playwright/test';

test.describe('Landing Page Modular E2E', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
  });

  test('deve renderizar a HeroSection com a headline oficial e botão de acesso', async ({ page }) => {
    await expect(page.locator('.b360-hero-title')).toContainText(/Veja onde suas vendas travam/i);
    const ctaButton = page.locator('.b360-topbar button', { hasText: 'Entrar' });
    await expect(ctaButton).toBeVisible();
    await ctaButton.click();
    await expect(page).toHaveURL(/\/login/);
    await expect(page.locator('#login-email')).toBeVisible();
  });

  test('deve navegar corretamente pelas seções de âncora', async ({ page }) => {
    for (const [label, anchor] of [
      ['11 módulos', '#destaques'],
      ['Ganhos', '#ganhos'],
      ['Integrações', '#ecossistema'],
    ] as const) {
      await page.locator('.b360-topnav a', { hasText: label }).click();
      await expect(page.locator(anchor)).toBeInViewport();
    }
  });

  test('deve exibir os 11 módulos integrados e abrir o detalhe do pilar', async ({ page }) => {
    const cards = page.locator('.b360-modules-list .b360-module-card-btn');
    await expect(cards).toHaveCount(11);
    await cards.first().scrollIntoViewIfNeeded();
    await cards.first().focus(); await page.keyboard.press('Enter');
    await expect(cards.first()).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.b360-module-preview h3')).toHaveText('Hub Comercial');
    await cards.nth(1).evaluate((el) => (el as HTMLButtonElement).click());
    await expect(page.locator('.b360-module-preview h3')).toHaveText('Inteligência de Mercado');

  });
});
