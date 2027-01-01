import { describe, expect, it } from 'vitest';
import {
  getPulseGlowInfiniteVariants,
  getPulseGlowVariants,
  getShimmerVariants,
} from './motion.js';

describe('loops opacity/backgroundPosition × reduced-motion', () => {
  it('zera pulseGlow quando reduceMotion', () => {
    const v = getPulseGlowVariants(true);
    expect(JSON.stringify(v)).not.toContain('Infinity');
    expect(v.animate).toEqual({ scale: 1, opacity: 1 });
  });
  it('zera shimmer quando reduceMotion', () => {
    const v = getShimmerVariants(true);
    expect(JSON.stringify(v)).not.toContain('Infinity');
    expect(v.animate).toEqual({ backgroundPosition: '0% 0' });
  });
  it('zera pulseGlowInfinite quando reduceMotion e mantém loop sem preferência', () => {
    const repeatOf = (v: ReturnType<typeof getPulseGlowVariants>) =>
      (v.animate as { transition?: { repeat?: number } })?.transition?.repeat;
    expect(repeatOf(getPulseGlowInfiniteVariants(true))).toBeUndefined();
    expect(repeatOf(getPulseGlowInfiniteVariants(false))).toBe(Infinity);
    expect(repeatOf(getPulseGlowVariants(false))).toBe(Infinity);
    expect(repeatOf(getShimmerVariants(null))).toBe(Infinity);
  });
});
