import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(p, 'utf8');

describe('landing reduced-motion (id3779)', () => {
  it('Act3/Impeccable: progresso direto sem spring quando reduce', () => {
    const act3 = read('src/features/landing/luxury/components/Act3Singularity.tsx');
    expect(act3).toContain('useReducedMotion');
    expect(act3).toContain('const progress = reduce ? scrollYProgress : smoothProgress;');
    expect(act3).toContain('scaleX: progress');
    const imp = read('src/features/landing/pages/Landing360Impeccable.tsx');
    expect(imp).toContain('const progress = reduce ? scrollYProgress : smoothProgress;');
    expect(imp).toContain("behavior: reduce ? 'auto' : 'smooth'");
  });

  it('scroll suave JS condicionado a prefers-reduced-motion', () => {
    const hero = read('src/features/landing/components/hero-n1/HeroEditorialHeadline.tsx');
    expect(hero).toContain("matchMedia('(prefers-reduced-motion: reduce)')");
    expect(hero).toContain("behavior: reduce ? 'auto' : 'smooth'");
    const lux = read('src/features/landing/luxury/LuxuryLandingPage.tsx');
    expect(lux).toContain("matchMedia('(prefers-reduced-motion: reduce)')");
    expect(lux).toContain("behavior: reduce ? 'auto' : 'smooth'");
  });
});
