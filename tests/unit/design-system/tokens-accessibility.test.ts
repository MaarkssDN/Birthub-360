import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Funções auxiliares para cálculo matemático rigoroso de contraste WCAG 2.2 AA.
 * Especificação: https://www.w3.org/TR/WCAG22/#contrast-minimum
 */
function parseHexToRgb(hex: string): [number, number, number] {
  const cleanHex = hex.replace('#', '').trim();
  const fullHex = cleanHex.length === 3
    ? cleanHex.split('').map((c) => c + c).join('')
    : cleanHex;
  const num = parseInt(fullHex, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function calculateLuminance([r, g, b]: [number, number, number]): number {
  const srgb = [r / 255, g / 255, b / 255].map((val) => {
    return val <= 0.04045 ? val / 12.92 : Math.pow((val + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * srgb[0] + 0.7152 * srgb[1] + 0.0722 * srgb[2];
}

function calculateContrastRatio(hexForeground: string, hexBackground: string): number {
  const lum1 = calculateLuminance(parseHexToRgb(hexForeground));
  const lum2 = calculateLuminance(parseHexToRgb(hexBackground));
  const lighter = Math.max(lum1, lum2);
  const darker = Math.min(lum1, lum2);
  return (lighter + 0.05) / (darker + 0.05);
}

describe('Design System V2 — Tokens & WCAG 2.2 AA Contrast Gate', () => {
  const officialCssPath = path.resolve(process.cwd(), 'src/styles/official-identity.css');
  const globalsCssPath = path.resolve(process.cwd(), 'src/styles/globals.css');
  const tokensCssPath = path.resolve(process.cwd(), 'identidade-visual/birthhub360/tokens/birthhub360.css');

  it('confirma presença e integridade dos tokens canônicos da Paleta Neon V2', () => {
    const tokensContent = fs.readFileSync(tokensCssPath, 'utf8');

    expect(tokensContent).toContain('--color-heading-cyan: #00D4FF');
    expect(tokensContent).toContain('--color-heading-pink: #FF2D9B');
    expect(tokensContent).toContain('--color-heading-gold: #FFC107');
    expect(tokensContent).toContain('--color-heading-iris: #8B7DFF');
    expect(tokensContent).toContain('--palette-neon-black: #0D0D0D');
    expect(tokensContent).toContain('--palette-neon-white: #F8F9FF');
    expect(tokensContent).toContain('--palette-neon-card: #14141A');
  });

  it('valida contraste WCAG 2.2 AA no tema Dark (texto normal >= 4.5:1 e controles >= 3.0:1)', () => {
    const darkCanvas = '#0D0D0D';
    const darkCard = '#14141A';
    const textPrimary = '#F8F9FF';
    const textSecondary = '#9EADC8';
    const cyanBrand = '#00D4FF';

    // Texto de leitura contra o canvas e card
    const ratioTextOnCanvas = calculateContrastRatio(textPrimary, darkCanvas);
    const ratioTextOnCard = calculateContrastRatio(textPrimary, darkCard);
    const ratioMutedOnCanvas = calculateContrastRatio(textSecondary, darkCanvas);
    const ratioCyanOnCanvas = calculateContrastRatio(cyanBrand, darkCanvas);

    expect(ratioTextOnCanvas).toBeGreaterThanOrEqual(4.5);
    expect(ratioTextOnCard).toBeGreaterThanOrEqual(4.5);
    expect(ratioMutedOnCanvas).toBeGreaterThanOrEqual(4.5);
    // Neon Cyan é elemento de destaque/UI e grandes títulos (>= 3.0:1)
    expect(ratioCyanOnCanvas).toBeGreaterThanOrEqual(3.0);
  });

  it('valida contraste WCAG 2.2 AA no tema Light para tokens adaptados (>= 4.5:1)', () => {
    const lightCanvas = '#F4F7FB';
    const lightCard = '#FFFFFF';
    const lightTextPrimary = '#0F172A';
    const lightTextSecondary = '#475569';
    const lightBrandPrimary = '#0369A1'; // Adaptado para AA no claro
    const lightDanger = '#B91C1C';
    const lightGold = '#92400E';

    expect(calculateContrastRatio(lightTextPrimary, lightCanvas)).toBeGreaterThanOrEqual(4.5);
    expect(calculateContrastRatio(lightTextPrimary, lightCard)).toBeGreaterThanOrEqual(4.5);
    expect(calculateContrastRatio(lightTextSecondary, lightCanvas)).toBeGreaterThanOrEqual(4.5);
    expect(calculateContrastRatio(lightBrandPrimary, lightCanvas)).toBeGreaterThanOrEqual(4.5);
    expect(calculateContrastRatio(lightDanger, lightCanvas)).toBeGreaterThanOrEqual(4.5);
    expect(calculateContrastRatio(lightGold, lightCanvas)).toBeGreaterThanOrEqual(4.5);
  });

  it('confirma que !important em globals.css restringe-se estritamente a prefers-reduced-motion', () => {
    const globalsContent = fs.readFileSync(globalsCssPath, 'utf8');

    // Remove comentários
    const withoutComments = globalsContent.replace(/\/\*[\s\S]*?\*\//g, '');
    // Remove blocos de prefers-reduced-motion permitidos por WCAG 2.3.3
    const withoutReducedMotion = withoutComments.replace(/@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*?\}\s*\}/g, '');

    const importantMatches = withoutReducedMotion.match(/!important/g);
    expect(importantMatches).toBeNull();
  });

  it('confirma tipografia oficial exclusiva (Sora, Inter, IBM Plex Mono) sem famílias externas no @theme', () => {
    const globalsContent = fs.readFileSync(globalsCssPath, 'utf8');

    // Não deve conter famílias legadas descartadas (Nunito, Outfit, Plus Jakarta Sans)
    expect(globalsContent).not.toContain('font-family: "Nunito"');
    expect(globalsContent).not.toContain('font-family: "Outfit"');
    expect(globalsContent).not.toContain('font-family: "Plus Jakarta Sans"');

    // Confirma as 3 fontes self-hosted canônicas
    expect(globalsContent).toContain('font-family: "Inter"');
    expect(globalsContent).toContain('font-family: "IBM Plex Mono"');
    expect(globalsContent).toContain('font-family: "Sora"');
  });
});
