import { afterEach, describe, expect, it, vi } from 'vitest';
import { prefersReducedMotion, scrollBehavior } from '../motion.js';

function stubMatchMedia(reduced: boolean) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: reduced && query.includes('prefers-reduced-motion'),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
}

afterEach(() => {
  delete document.documentElement.dataset.reducedMotion;
  vi.unstubAllGlobals();
});

describe('prefersReducedMotion (SO + toggle in-app)', () => {
  it('false sem preferência do SO e sem toggle', () => {
    stubMatchMedia(false);
    expect(prefersReducedMotion()).toBe(false);
    expect(scrollBehavior()).toBe('smooth');
  });

  it('true com prefers-reduced-motion do SO', () => {
    stubMatchMedia(true);
    expect(prefersReducedMotion()).toBe(true);
    expect(scrollBehavior()).toBe('auto');
  });

  it('true com toggle in-app mesmo sem preferência do SO (P1 AUDIT-MOTION-A11Y)', () => {
    stubMatchMedia(false);
    document.documentElement.dataset.reducedMotion = 'true';
    expect(prefersReducedMotion()).toBe(true);
    expect(scrollBehavior()).toBe('auto');
  });

  it('toggle desligado não força reduced', () => {
    stubMatchMedia(false);
    document.documentElement.dataset.reducedMotion = 'false';
    expect(prefersReducedMotion()).toBe(false);
  });
});
