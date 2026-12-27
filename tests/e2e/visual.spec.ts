import { test, expect } from '@playwright/test';
import { navigateViaSidebar, signUp, uniqueTestEmail, waitForAppReady } from './helpers';

// Regressão visual das telas-chave, light e dark. Primeira execução (`npx playwright test
// tests/e2e/visual.spec.ts --update-snapshots`) gera os PNGs de baseline em
// tests/e2e/visual.spec.ts-snapshots/ — commitar essa pasta como referência. Execuções seguintes
// comparam pixel a pixel e falham se algo mudar visualmente sem querer.
//
// maxDiffPixels dá folga pro relógio ao vivo (ClockCalendarWidget, atualiza a cada segundo) e pra
// jitter normal de anti-aliasing/fontes entre execuções — sem isso a screenshot nunca estabiliza
// (o segundo do relógio muda enquanto o Playwright tira a foto de novo pra comparar consigo mesma).
//
// Achado real (CI do PR #407, pós barra de filtros da Onda B2a): com a baseline crm-board-*
// atualizada corretamente, o diff residual ficou consistentemente em 600-660px (ratio 0.01) — a
// baseline foi gerada num runner do GitHub Actions (job "Gerar baselines visuais Linux") e
// comparada contra outro runner efêmero diferente rodando a suíte normal; a imagem de diff mostra
// que a divergência inteira está no anti-aliasing do texto do rótulo "Filtrar por dono:" e do
// select "Todos os donos" (a barra de filtros nova tem mais texto na tela que antes, logo mais
// área sensível a esse jitter entre runners), não numa mudança de layout real. 900px dá folga
// real acima do observado sem mascarar uma regressão de verdade (que produziria milhares de
// pixels de diff, como já aconteceu quando a baseline estava genuinamente desatualizada).
//
// Atualização (CI do PR #501, sem nenhuma mudança em Pipeline CRM/Kanban): o mesmo diff subiu pra
// 970/989/1007px em 3 runs seguidos (2 commits distintos) — mesmo padrão (mesmo rótulo, ratio
// 0.01, ordem de grandeza de dezenas/centenas de pixels, não milhares), só um pouco mais alto do
// que o range de 2026 anterior. 1300px preserva a mesma folga proporcional acima do observado sem
// abrir espaço pra uma regressão real (que continua na casa de milhares de pixels, não centenas).
const SCREENSHOT_OPTIONS = { fullPage: true, maxDiffPixels: 1300 };
// O dashboard também tem a saudação por horário do dia e a data de hoje (greeting()/todayLabel em
// SinglePageDashboard.tsx — "Bom dia"/"Boa tarde"/"Boa noite" e a data por extenso, cada
// combinação com largura de texto diferente da baseline capturada num dia/hora diferentes) e o
// ClockCalendarWidget (relógio ao vivo com segundos, dia/data por extenso, e destaque de "hoje" —
// uma célula inteira do calendário — que muda de posição conforme o dia do mês em que a baseline
// foi capturada vs. o dia em que o CI roda). Isso era a causa de diffs intermitentes de milhares
// de pixels em runs sem nenhuma mudança real na tela (ex.: 3054px num commit só de docs).
// Mascarado via data-testid (blocos puramente informativos, não afetam o layout dos elementos
// vizinhos) em vez de só alargar o orçamento de diff pra essa tela inteira, que continua no mesmo
// padrão das outras (600).
//
// Achado real (onda 43): mesmo com os dois acima mascarados, o card "Leads Ganhos por Mês"
// (GlowChart.tsx, `<Area animationDuration={2000}>` do Recharts) ainda causava dezenas de milhares
// de pixels de diff — a animação de entrada do gráfico (interna ao Recharts/react-smooth, não é
// CSS, então `disableAnimations` do Playwright não a alcança) fica ~2s desenhando o path da área,
// e o "captured a stable screenshot" do Playwright trava num frame qualquer dessa animação,
// diferente a cada execução. Mesmo tratamento: mascarado via data-testid em vez de tentar
// sincronizar com o fim da animação.
//
// Achado real (investigação de CI do PR #328): mesmo com os três acima mascarados, o
// RevenueSignalOrb (r3f/three.js, ícone-orbe 3D com rotação contínua enquanto visível — ver
// `DeferredRevenueSignalOrb.tsx`/`RevenueSignalOrb.tsx`) nunca tinha sido mascarado, então cada
// tentativa de captura via `toHaveScreenshot` pegava o orbe num ângulo de rotação diferente —
// diff de dezenas de milhares de pixels que nunca estabilizava mesmo depois de 500ms de espera.
// Não é regressão de nenhuma mudança recente no orbe (o widget já existia sem máscara antes);
// só nunca tinha sido pego porque a suíte E2E nunca tinha chegado a rodar de ponta a ponta neste
// PR (falhava antes, em gates anteriores do mesmo job). Mesmo tratamento dos casos acima.
const DASHBOARD_SCREENSHOT_OPTIONS = { fullPage: true, maxDiffPixels: 600 };

async function setTheme(page: import('@playwright/test').Page, theme: 'light' | 'dark') {
  await page.addInitScript((t) => {
    window.localStorage.setItem('birthhub360_theme', t);
  }, theme);
}

/** Aguarda fontes, animações Web Animations API (best-effort) e 2 frames antes do snapshot. */
async function waitForVisualStability(page: import('@playwright/test').Page) {
  await page
    .evaluate(async () => {
      if ('fonts' in document) {
        await document.fonts.ready;
      }
    })
    .catch(() => {});
  await page
    .waitForFunction(
      () => document.getAnimations().every((a) => a.playState !== 'running'),
      undefined,
      { timeout: 2_000 },
    )
    .catch(() => {});
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
}

// Baselines *-chromium-linux.png geradas dentro do CI (job `visual-baselines`,
// workflow_dispatch em ci.yml, run 32521483569) e commitadas ao lado das *-chromium-win32.png já
// existentes — ver .agents/handoffs/onda-6/14-para-08-baselines-visuais-linux.md.
test.describe('Regressão visual', () => {
  for (const theme of ['light', 'dark'] as const) {
    test(`Painel Central (dashboard) — ${theme}`, async ({ page }) => {
      await setTheme(page, theme);
      await signUp(page, { email: uniqueTestEmail(`visual-dash-${theme}`) });
      await waitForAppReady(page);
      await waitForVisualStability(page);
      await expect(page).toHaveScreenshot(`dashboard-${theme}.png`, {
        ...DASHBOARD_SCREENSHOT_OPTIONS,
        mask: [
          page.getByTestId('dashboard-greeting'),
          page.getByTestId('clock-calendar-widget'),
          page.getByTestId('dashboard-analytics-chart'),
          page.getByTestId('revenue-signal-orb'),
        ],
      });
    });

    test(`Pipeline CRM — ${theme}`, async ({ page }) => {
      await setTheme(page, theme);
      await signUp(page, { email: uniqueTestEmail(`visual-crm-${theme}`) });
      // Navegação modular (rail + painel contextual): não existe mais botão "Pipeline CRM" na
      // sidebar plana — ver APP_NAV/navigateViaSidebar em ./helpers. Clique em label inexistente
      // estourava os 60s do teste inteiro (era a causa da falha do workflow
      // visual-baseline-update, run 43682350083).
      await navigateViaSidebar(page, 'crm');
      await waitForAppReady(page);
      // As colunas do Kanban (h3 com o nome da etapa, ex.: "Lead Recebido") só renderizam depois
      // que `loading` do CrmBoard termina — enquanto carrega aparece "Carregando pipeline
      // comercial..." e em erro aparece o EmptyState (que não tem esses headings, então o teste
      // falha honestamente em vez de baselinear uma tela de erro).
      await expect(page.getByRole('heading', { name: 'Lead Recebido' }).first()).toBeVisible({
        timeout: 30_000,
      });
      await waitForVisualStability(page);
      await expect(page).toHaveScreenshot(`crm-board-${theme}.png`, SCREENSHOT_OPTIONS);
    });
  }

  test('Formulário de novo contato aberto — light', async ({ page }) => {
    await setTheme(page, 'light');
    await signUp(page, { email: uniqueTestEmail('visual-contact-form') });
    // Idem Pipeline CRM: "Decisores" era o rótulo da sidebar plana antiga. Hoje a tela é
    // "Contatos & Decisores", destino `contacts` da navegação modular.
    await navigateViaSidebar(page, 'contacts');
    await waitForAppReady(page);
    // Sinal determinístico de que a lista terminou de carregar: o subtítulo do PageTitleCard
    // troca "Carregando..." por "N contatos no banco de dados". Substitui o
    // waitForLoadState('networkidle') removido — networkidle é desencorajado pelo próprio
    // Playwright e já provou não funcionar neste app (EventSource /api/notifications/stream
    // mantém a rede ocupada — ver helpers.ts).
    await expect(page.getByText(/contatos? no banco de dados/).first()).toBeVisible({
      timeout: 30_000,
    });

    await page
      .getByRole('button', { name: /Novo Contato|Adicionar Primeiro Contato/ })
      .first()
      .click();
    await expect(page.getByRole('heading', { name: 'Novo Contato', exact: true })).toBeVisible();
    await expect(page).toHaveScreenshot('contact-form-light.png', { maxDiffPixels: 200 });
  });
});
