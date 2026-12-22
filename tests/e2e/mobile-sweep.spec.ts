import { expect, test } from '@playwright/test';
import { signUp, uniqueTestEmail, waitForAppReady } from './helpers';
import { waitForUiSettled } from './ui-settle';

const MOBILE_VIEWPORT = { width: 393, height: 851 };

const MODULES = [
  'crm360',
  'mesa-tratamento',
  'propostas',
  'cadence',
  'roleplay',
  'qualification_matrix',
  'objections_matrix',
  'chatbook',
  'intelligence',
  'market-intelligence',
  'topic_training',
  'bitrix',
  'reports',
  'integrations',
  'knowledge',
  'winloss',
  'calendar',
  'notifications',
  'automations',
  'usage',
  'editor',
  'team',
  'prospect',
  'dashboard',
  'crm',
  'contacts',
  'companies',
  'activities',
  'analytics',
  'settings',
  'workspace',
  'commercial_intelligence',
  'copiloto_ia',
  'daily-plan',
  'sdr-diagnostic-joao',
  'module-access',
] as const;

interface ModuleFailure {
  module: string;
  reason: string;
}

test.describe('Onda 4 mobile sweep', () => {
  test.use({
    viewport: MOBILE_VIEWPORT,
    isMobile: true,
    hasTouch: true,
  });

  test('todos os módulos navegáveis ficam utilizáveis sem overflow horizontal ou tela branca', async ({
    page,
  }) => {
    test.setTimeout(180_000);

    await signUp(page, {
      email: uniqueTestEmail('mobile-sweep'),
      name: `E2E Mobile Sweep ${Date.now()}`,
    });

    const failures: ModuleFailure[] = [];

    for (const module of MODULES) {
      await test.step(`/app/${module}`, async () => {
        try {
          await page.goto(`/app/${module}`, {
            waitUntil: 'domcontentloaded',
            timeout: 30_000,
          });
          await waitForAppReady(page);

          // Aguarda componentes lazy que calculam layout/renderizam após o primeiro paint assentarem.
          await waitForUiSettled(page);

          const dimensions = await page
            .evaluate(() => {
              const documentElement = document.documentElement;
              const body = document.body;
              return {
                clientWidth: documentElement.clientWidth,
                scrollWidth: Math.max(documentElement.scrollWidth, body.scrollWidth),
              };
            })
            .catch(async () => {
              await waitForUiSettled(page);
              return page.evaluate(() => ({
                clientWidth: document.documentElement.clientWidth,
                scrollWidth: Math.max(
                  document.documentElement.scrollWidth,
                  document.body.scrollWidth,
                ),
              }));
            });
          const overflowPx = dimensions.scrollWidth - dimensions.clientWidth;

          if (overflowPx > 4) {
            failures.push({
              module,
              reason: `overflow horizontal de ${overflowPx}px (viewport=${dimensions.clientWidth}px, conteúdo=${dimensions.scrollWidth}px)`,
            });
          }

          const bodyText = await page
            .locator('body')
            .innerText()
            .catch(() => '');
          if (bodyText.trim().length < 20) {
            failures.push({
              module,
              reason: 'conteúdo visível insuficiente; possível tela branca',
            });
          }
        } catch (error) {
          failures.push({
            module,
            reason: error instanceof Error ? error.message : String(error),
          });
        }
      });
    }

    expect(
      failures,
      failures.map(({ module, reason }) => `/app/${module}: ${reason}`).join('\n'),
    ).toEqual([]);
  });
});
