import { describe, expect, it } from 'vitest';

/** Contraste WCAG dos pares corrigidos no lote contraste-tokens.
 *  Valores dos tokens em src/styles/globals.css (claro/escuro). */
function luminancia([r, g, b]: number[]): number {
  const canal = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * canal(r) + 0.7152 * canal(g) + 0.0722 * canal(b);
}
function hex(s: string): number[] {
  return [0, 2, 4].map((i) => Number.parseInt(s.slice(i, i + 2), 16));
}
function mistura(fg: number[], alfa: number, bg: number[]): number[] {
  return fg.map((f, i) => Math.round(f * alfa + bg[i] * (1 - alfa)));
}
function contraste(fg: number[], bg: number[]): number {
  const [hi, lo] = [luminancia(fg), luminancia(bg)].sort((a, b) => b - a);
  return (hi + 0.05) / (lo + 0.05);
}

const BRANCO = hex('ffffff');
const SURFACE_ESCURA = hex('14141a');
const INK2_CLARO = hex('475569');
const INK2_ESCURO = hex('38bdf8');

describe('contraste AA dos tokens (texto pequeno >= 4.5:1)', () => {
  it('ink-2 cheio passa nos dois temas (missão concluída, passo futuro, NO_DATA)', () => {
    expect(contraste(INK2_CLARO, BRANCO)).toBeGreaterThanOrEqual(4.5);
    expect(contraste(INK2_ESCURO, SURFACE_ESCURA)).toBeGreaterThanOrEqual(4.5);
  });

  it('ink-2/70 e opacity-50 reprovavam no claro (regressão documentada)', () => {
    expect(contraste(mistura(INK2_CLARO, 0.7, BRANCO), BRANCO)).toBeLessThan(4.5);
    expect(contraste(mistura(INK2_CLARO, 0.5, BRANCO), BRANCO)).toBeLessThan(4.5);
  });

  it('placeholder do copiloto a 60% passa sobre o painel escuro', () => {
    expect(contraste(mistura(hex('f8f9ff'), 0.6, SURFACE_ESCURA), SURFACE_ESCURA)).toBeGreaterThanOrEqual(4.5);
    expect(contraste(mistura(hex('f8f9ff'), 0.3, SURFACE_ESCURA), SURFACE_ESCURA)).toBeLessThan(4.5);
  });
});
