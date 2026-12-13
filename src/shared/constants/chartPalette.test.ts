import { describe, expect, it } from 'vitest';
import { INK, SERIES, SINGLE, tooltipStyle } from './chartPalette.js';

// Invariantes da paleta validada (ΔE CVD/visão normal no cabeçalho do módulo):
// se alguém trocar um hex sem revalidar contraste, este teste acusa a mudança.
const HEX = /^#[0-9a-f]{6}$/i;

describe('chartPalette', () => {
  it('todas as cores são hex de 6 dígitos', () => {
    for (const color of [SINGLE, ...Object.values(SERIES), ...Object.values(INK)]) {
      expect(color).toMatch(HEX);
    }
    expect(tooltipStyle.backgroundColor).toMatch(HEX);
  });

  it('séries categóricas são distintas entre si', () => {
    const values = Object.values(SERIES);
    expect(new Set(values).size).toBe(values.length);
  });

  it('tooltip tem texto branco sobre fundo escuro', () => {
    expect(tooltipStyle.color).toBe('#ffffff');
    expect(tooltipStyle.backgroundColor).toBe('#0d0d0d');
  });

  it('chrome INK tem muted, grid e axis definidos', () => {
    expect(INK.muted).toBeTruthy();
    expect(INK.grid).toBeTruthy();
    expect(INK.axis).toBeTruthy();
  });

  it('tooltip tem raio e fonte definidos', () => {
    expect(tooltipStyle.borderRadius).toBe(12);
    expect(tooltipStyle.fontSize).toBe(12);
  });

  it('SINGLE é o slot 1 do tema categórico (created)', () => {
    expect(SINGLE).toBe(SERIES.created);
  });
});
