import { describe, expect, it } from 'vitest';
import { float3D, guardedLoopVariants, pulseGlow, pulseGlowInfinite, shimmer } from './motion';

describe('guardedLoopVariants — guarda reduced-motion dos loops latentes', () => {
  it('sem reduce devolve o variant original (loop intacto)', () => {
    expect(guardedLoopVariants(false, pulseGlow, { opacity: 1 })).toBe(pulseGlow);
    expect(guardedLoopVariants(null, shimmer, { backgroundPosition: '0% 0' })).toBe(shimmer);
  });

  it('com reduce troca animate por estado estático sem repeat', () => {
    const guarded = guardedLoopVariants(true, pulseGlow, { opacity: 1 });
    expect(guarded.animate).toEqual({ opacity: 1 });
    expect(JSON.stringify(guarded.animate)).not.toContain('Infinity');
    // initial preservado
    expect(guarded.initial).toEqual(pulseGlow.initial);
  });

  it('variants latentes seguem sendo loop infinito (documentados, sem consumidor)', () => {
    for (const variant of [pulseGlow, shimmer, pulseGlowInfinite, float3D]) {
      const animate = variant.animate as { transition?: { repeat?: number } };
      expect(animate.transition?.repeat).toBe(Infinity);
    }
  });
});
