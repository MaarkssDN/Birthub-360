import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(p, 'utf8');

describe('landing update freeze (id3792)', () => {
  it('Act4: cronômetro congelado em reduced-motion e valor decorativo aria-hidden', () => {
    const act4 = read('src/features/landing/luxury/components/Act4TacticalEngine.tsx');
    expect(act4).toContain('useReducedMotion');
    expect(act4).toContain('const timerRunning = !reduce');
    expect(act4).toContain('}, [timerRunning]);');
    expect(act4).toContain('aria-hidden="true"');
    expect(act4).toContain('sr-only">Sessão ilustrativa em andamento');
    expect(act4).not.toContain('aria-live');
  });

  it('HUD: latência congelada em reduced-motion e telemetria ilustrativa sr-only', () => {
    const hud = read('src/features/landing/luxury/components/LuxuryHeaderHUD.tsx');
    expect(hud).toContain('useReducedMotion');
    expect(hud).toContain('const jitterRunning = !reduce');
    expect(hud).toContain('}, [jitterRunning]);');
    expect(hud).toContain('aria-hidden="true"');
    expect(hud).toContain('sr-only">Telemetria ilustrativa');
    expect(hud).not.toContain('aria-live');
  });
});
