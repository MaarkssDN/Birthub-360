import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// id3796: navs de landing + FloatingNavbar + Breadcrumb (tabs) sem aria-label.
const cases: Array<[string, string]> = [
  ['src/features/voice-hub/pages/LandingInnovative.tsx', 'Navegação principal'],
  ['src/features/voice-hub/components/landing/LandingNavbar.tsx', 'Navegação principal'],
  ['src/features/landing/pages/Landing360Impeccable.tsx', 'Navegação principal'],
  ['src/features/landing/luxury/components/LuxuryHeaderHUD.tsx', 'Navegação principal'],
  ['src/components/ui/FloatingNavbar.tsx', 'Navegação principal'],
  ['src/features/voice-hub/components/design-system/tabs.tsx', 'Navegação estrutural (Breadcrumb)'],
];

describe('aria-label nos landmarks nav (id3796)', () => {
  it.each(cases)('%s nomeia o nav como "%s"', (file, label) => {
    const source = readFileSync(join(process.cwd(), file), 'utf8');
    expect(source).toContain(`<nav aria-label="${label}"`);
  });

  it('nenhum dos 6 arquivos mantém <nav sem aria-label', () => {
    for (const [file] of cases) {
      const source = readFileSync(join(process.cwd(), file), 'utf8');
      const navs = source.match(/<nav(?=[\s>])[^>]*>/g) ?? [];
      expect(navs.length).toBeGreaterThan(0);
      for (const nav of navs) expect(nav).toContain('aria-label=');
    }
  });
});
