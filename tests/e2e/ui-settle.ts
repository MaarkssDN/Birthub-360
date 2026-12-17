import type { Page } from '@playwright/test';

/**
 * Espera determinística de assentamento da UI — substitui `waitForTimeout`
 * fixo (vetor de flaky da AUDIT-TESTES-20261215: 13× no E2E).
 *
 * `document.getAnimations()` só enxerga a Web Animations API; o Framer Motion
 * anima opacity/transform via requestAnimationFrame escrevendo estilo direto,
 * então um buffer fixo era usado para cobrir a maior animação de entrada
 * conhecida. Aqui observamos o efeito: fontes carregadas, nenhuma animação
 * WAAPI finita rodando e a geometria dos elementos visíveis estável por
 * quadros consecutivos. Resolve assim que assenta (rápido em máquina rápida)
 * e só estoura o teto se a UI nunca estabilizar — falha honesta, não sleep.
 */
export async function waitForUiSettled(page: Page, timeoutMs = 10_000): Promise<void> {
  await page.evaluate(async (timeout) => {
    await document.fonts.ready;
    const deadline = performance.now() + timeout;
    const signature = (): string => {
      let hash = 0;
      const elements = document.body.querySelectorAll('*');
      for (const el of elements) {
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) continue;
        hash =
          (hash * 31 +
            Math.round(rect.top) +
            Math.round(rect.left) * 7 +
            Math.round(rect.width) * 13 +
            Math.round(rect.height) * 17) |
          0;
      }
      return `${elements.length}:${hash}:${document.documentElement.scrollHeight}`;
    };
    let last = signature();
    let stableFrames = 0;
    while (performance.now() < deadline) {
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      const runningFinite = document
        .getAnimations()
        .some(
          (animation) =>
            animation.playState === 'running' &&
            animation.effect?.getComputedTiming().iterations !== Infinity,
        );
      const current = signature();
      if (!runningFinite && current === last) {
        stableFrames += 1;
        if (stableFrames >= 5) return;
      } else {
        stableFrames = 0;
        last = current;
      }
    }
    throw new Error(`waitForUiSettled: UI não estabilizou em ${timeout}ms`);
  }, timeoutMs);
}
