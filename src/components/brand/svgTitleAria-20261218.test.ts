import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Varredura SVG inline sem title/aria-hidden (Tina 39): ícones de marca e
// pilares são decorativos junto a texto — padrão aria-hidden, sobrescrevível
// via {...props} do chamador. O emblema oficial, autônomo, é informativo:
// role="img" com nome acessível.
const svgTags = (file: string) => readFileSync(file, 'utf8').match(/<svg\b[^>]*>/gs) ?? [];

describe('SVG inline brand/landing (Tina 39)', () => {
  it('ícones Company/Pillar nascem decorativos e não focáveis', () => {
    for (const file of [
      'src/components/brand/CompanyBrandIcon.tsx',
      'src/components/brand/PillarIcons.tsx',
    ]) {
      const tags = svgTags(file);
      expect(tags.length).toBeGreaterThan(0);
      for (const tag of tags) {
        expect(tag).toContain('aria-hidden="true"');
        expect(tag).toContain('focusable="false"');
        // default antes do spread: chamador pode sobrescrever
        expect(tag.indexOf('aria-hidden')).toBeLessThan(tag.indexOf('{...props}'));
      }
    }
  });

  it('emblema oficial tem nome acessível e órbita do hero é decorativa', () => {
    const logo = readFileSync('src/components/brand/BirthHubLogo.tsx', 'utf8');
    expect(logo).toContain('role="img"');
    expect(logo).toContain('aria-label="Birth Hub 360°"');
    const orbit = readFileSync('src/features/landing/components/hero-n1/HeroOrbit360.tsx', 'utf8');
    expect(orbit).toContain('<svg aria-hidden="true" focusable="false"');
  });
});
