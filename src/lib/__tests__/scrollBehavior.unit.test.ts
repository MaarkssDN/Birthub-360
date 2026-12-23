import { afterEach, describe, expect, it, vi } from 'vitest';
import { scrollBehavior } from '../scrollBehavior';

describe('scrollBehavior', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('auto com prefers-reduced-motion', () => {
    vi.stubGlobal('window', { matchMedia: () => ({ matches: true }) });
    expect(scrollBehavior()).toBe('auto');
  });
  it('smooth sem preferência', () => {
    vi.stubGlobal('window', { matchMedia: () => ({ matches: false }) });
    expect(scrollBehavior()).toBe('smooth');
  });
});
