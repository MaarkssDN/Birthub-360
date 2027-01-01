import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const act4 = readFileSync(
  'src/features/landing/luxury/components/Act4TacticalEngine.tsx',
  'utf8',
);
const pillar = readFileSync('src/features/landing/components/pillars/PillarContent.tsx', 'utf8');

describe('figure/figcaption mockups Act4/Pillar (id4142)', () => {
  it('Act4: console é figure nomeada pela figcaption com a ressalva', () => {
    expect(act4).toContain('<figure');
    expect(act4).toContain('aria-labelledby={captionId}');
    expect(act4).toContain('<figcaption id={captionId} className="sr-only">');
    expect(act4).toContain('Console executivo ilustrativo — cenário com dados simulados.');
    // figcaption é o último filho da figure
    expect(act4.indexOf('</figcaption>')).toBeLessThan(act4.indexOf('</figure>'));
    expect(act4.slice(act4.indexOf('</figcaption>'), act4.indexOf('</figure>'))).not.toContain(
      '<div',
    );
  });

  it('Pillar: visualizador é figure nomeada pela figcaption com a ressalva', () => {
    expect(pillar).toContain('<figure aria-labelledby={captionId}');
    expect(pillar).toContain('<figcaption id={captionId} className="sr-only">');
    expect(pillar).toContain('Interface operacional — simulação baseada em dados operacionais.');
    expect(pillar.indexOf('</figcaption>')).toBeLessThan(pillar.indexOf('</figure>'));
    expect(
      pillar.slice(pillar.indexOf('</figcaption>'), pillar.indexOf('</figure>')),
    ).not.toContain('<div');
  });

  it('ids de legenda são únicos por instância (useId)', () => {
    expect(act4).toContain('const captionId = useId();');
    expect(pillar).toContain('const captionId = React.useId();');
  });
});
