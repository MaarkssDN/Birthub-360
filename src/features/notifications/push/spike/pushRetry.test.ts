import { describe, expect, it } from 'vitest';
import { atrasoMs, classificar, deveRepetir, MAX_TENTATIVAS } from './pushRetry.js';

describe('retry Web Push', () => {
  it('classifica aceite, morta, transitório e definitivo', () => {
    expect(classificar(201)).toBe('aceito');
    expect(classificar(410)).toBe('revogar-assinatura');
    expect(classificar(404)).toBe('revogar-assinatura');
    expect(classificar(429)).toBe('repetir');
    expect(classificar(503)).toBe('repetir');
    expect(classificar(null)).toBe('repetir');
    expect(classificar(400)).toBe('falha-definitiva');
  });

  it('teto de tentativas e backoff com Retry-After', () => {
    expect(deveRepetir(503, MAX_TENTATIVAS - 1)).toBe(true);
    expect(deveRepetir(503, MAX_TENTATIVAS)).toBe(false);
    expect(deveRepetir(410, 1)).toBe(false);
    expect(atrasoMs(1, 10, 0)).toBe(10_000);
    expect(atrasoMs(2, null, 0.5)).toBe(2500);
    expect(atrasoMs(99, null, 1)).toBe(60_000);
  });
});
