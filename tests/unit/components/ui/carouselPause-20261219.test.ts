import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const source = readFileSync(
  join(process.cwd(), 'src/components/ui/Carousel.tsx'),
  'utf8',
);

describe('Carousel auto-avanço pausa hover/focus (Mia 35)', () => {
  it('autoplay pausa em hover e em foco dentro do carrossel', () => {
    expect(source).toContain('stopOnMouseEnter: true');
    expect(source).toContain('stopOnFocusIn: true');
    expect(source).toContain('stopOnInteraction: true');
  });

  it('autoplay não inicia com reduced-motion (SO ou toggle in-app)', () => {
    expect(source).toContain("matchMedia?.('(prefers-reduced-motion: reduce)')");
    expect(source).toContain("dataset.reducedMotion === 'true'");
    expect(source).toContain('autoPlay > 0 && !prefersReducedMotion');
  });
});
