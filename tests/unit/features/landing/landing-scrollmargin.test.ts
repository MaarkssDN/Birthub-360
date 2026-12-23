import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Âncoras da landing não podem pousar sob os headers sticky/fixo
// (gap id4248): topbar adaptativa 80px, Impeccable 72px, Luxury fixo
// ~92px sem scroll / ~68px com scroll.
describe('scroll-margin-top das seções ancoradas da landing', () => {
  it('adaptativa: os 6 ids da topbar têm scroll-margin-top de 112px', () => {
    const css = readFileSync('src/features/landing/pages/LandingAdaptive.css', 'utf8');
    for (const id of ['inicio', 'destaques', 'ia', 'ecossistema', 'provas-sociais', 'demonstracao']) {
      expect(css).toContain(`#${id}`);
    }
    expect(css).toMatch(/:is\(#inicio[^)]*\)\s*\{\s*scroll-margin-top:\s*112px/);
  });

  it('impeccable: .lp-sec[id] compensa o header sticky de 72px', () => {
    const css = readFileSync('src/features/landing/pages/Landing360Impeccable.css', 'utf8');
    expect(css).toMatch(/\.lp-sec\[id\]\s*\{\s*scroll-margin-top:\s*88px/);
    const page = readFileSync('src/features/landing/pages/Landing360Impeccable.tsx', 'utf8');
    for (const id of ['modules', 'how', 'security']) {
      expect(page).toContain(`<section id="${id}" className="lp-sec">`);
    }
  });

  it('luxury: as 4 seções ancoradas têm scroll-mt-24 (96px)', () => {
    const acts: Array<[string, string]> = [
      ['src/features/landing/luxury/components/Act2Dissonance.tsx', 'tese'],
      ['src/features/landing/luxury/components/Act3Singularity.tsx', 'orbita'],
      ['src/features/landing/luxury/components/Act4TacticalEngine.tsx', 'motor'],
      ['src/features/landing/luxury/components/Act5SovereigntyMetrics.tsx', 'metricas'],
    ];
    for (const [file, id] of acts) {
      const src = readFileSync(file, 'utf8');
      expect(src).toContain(`id="${id}"`);
      expect(src).toContain('scroll-mt-24');
    }
  });
});
