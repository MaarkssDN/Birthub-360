import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync('src/styles/globals.css', 'utf8');

describe('reduced-motion baseline covers animate-pulse/spin (CSS)', () => {
  it('OS media query neutralizes animation duration/iterations', () => {
    const block = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));
    expect(block).toContain('animation-duration: 0.01ms !important');
    expect(block).toContain('animation-iteration-count: 1 !important');
  });
  it('in-app toggle html[data-reduced-motion="true"] gets the same baseline', () => {
    const idx = css.indexOf('html[data-reduced-motion="true"] *');
    expect(idx).toBeGreaterThan(-1);
    const block = css.slice(idx, idx + 900);
    expect(block).toContain('animation-duration: 0.01ms !important');
    expect(block).toContain('animation-iteration-count: 1 !important');
    expect(block).toContain('transition-duration: 0.01ms !important');
    expect(block).toContain('scroll-behavior: auto !important');
  });
});
