import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(p, 'utf8');

describe('landing pausa fora da viewport/aba oculta (id3792)', () => {
  it('hook combina IntersectionObserver + visibilitychange com cleanup', () => {
    const hook = read('src/features/landing/luxury/components/useElementVisible.ts');
    expect(hook).toContain('new IntersectionObserver');
    expect(hook).toContain('entry.isIntersecting');
    expect(hook).toContain("document.addEventListener('visibilitychange'");
    expect(hook).toContain('!document.hidden');
    expect(hook).toContain('observer.disconnect()');
    expect(hook).toContain("document.removeEventListener('visibilitychange'");
  });

  it('Act4: cronômetro só roda visível, aba ativa e vista copilot', () => {
    const act4 = read('src/features/landing/luxury/components/Act4TacticalEngine.tsx');
    expect(act4).toContain('useElementVisible<HTMLElement>()');
    expect(act4).toContain('ref={sectionRef}');
    expect(act4).toContain(
      "const timerRunning = !reduce && sectionVisible && activeConsole === 'copilot';",
    );
    expect(act4).toContain('if (!timerRunning) return;');
  });

  it('HUD: jitter de latência só roda visível e com aba ativa', () => {
    const hud = read('src/features/landing/luxury/components/LuxuryHeaderHUD.tsx');
    expect(hud).toContain('useElementVisible<HTMLElement>()');
    expect(hud).toContain('ref={headerRef}');
    expect(hud).toContain('const jitterRunning = !reduce && headerVisible;');
    expect(hud).toContain('if (!jitterRunning) return;');
  });
});
