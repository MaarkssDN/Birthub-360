import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(p, 'utf8');

describe('progressbar aria (Ema 32, 2026-12-18)', () => {
  it('Progress do design-system voice-hub expõe role/valuenow/label', () => {
    const src = read('src/features/voice-hub/components/design-system/index.tsx');
    expect(src).toContain('role="progressbar"');
    expect(src).toContain('aria-valuenow={Math.round(clampedValue)}');
    expect(src).toContain('aria-label={label}');
    const call = read('src/features/voice-hub/pages/Dashboard/overviewSections.tsx');
    expect(call).toContain('label="Progresso do Setup"');
  });

  it('barra de XP do GamificationWidget expõe role/valuenow/label', () => {
    const src = read('src/components/ui/GamificationWidget.tsx');
    expect(src).toContain('role="progressbar"');
    expect(src).toContain('aria-valuenow={progressPercent}');
    expect(src).toContain('Progresso de XP para o Nível');
  });

  it('progressbars de onboarding já tinham valuenow+label (sem regressão)', () => {
    for (const p of [
      'src/components/onboarding/FirstStepsChecklist.tsx',
      'src/components/onboarding/v2/OnboardingChecklistV2.tsx',
    ]) {
      const src = read(p);
      expect(src).toContain('role="progressbar"');
      expect(src).toContain('aria-valuenow');
      expect(src).toContain('aria-label');
    }
  });
});
