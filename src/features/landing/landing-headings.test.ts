import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const landingDir = join(process.cwd(), 'src/features/landing');

function tsxFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return tsxFiles(path);
    return name.endsWith('.tsx') && !name.includes('.test.') ? [path] : [];
  });
}

function headingLevels(file: string): number[] {
  const source = readFileSync(file, 'utf8');
  return [...source.matchAll(/<(?:motion\.)?h([1-6])[\s>]/g)].map((m) => Number(m[1]));
}

describe('landing headings (id3819)', () => {
  it('não resta h4 na landing (saltos h2→h4 / h1→h4 corrigidos)', () => {
    const withH4 = tsxFiles(landingDir).filter((f) => headingLevels(f).includes(4));
    expect(withH4).toEqual([]);
  });

  it('arquivos corrigidos não sobem mais de um nível por heading', () => {
    const files = [
      'luxury/components/Act4TacticalEngine.tsx',
      'pages/Landing360Impeccable.tsx',
      'pages/landing360/Landing360Footer.tsx',
      'pages/landing360/Landing360Login.tsx',
      'pages/landing360/Landing360LoginDossier.tsx',
    ];
    for (const rel of files) {
      const levels = headingLevels(join(landingDir, rel));
      expect(levels.length, rel).toBeGreaterThan(0);
      for (let i = 1; i < levels.length; i += 1) {
        expect(levels[i] - levels[i - 1], `${rel}: h${levels[i - 1]}→h${levels[i]}`).toBeLessThanOrEqual(1);
      }
    }
    // Dossiê: h1 seguido dos pilares em h2 (h3 ainda saltaria).
    expect(headingLevels(join(landingDir, 'pages/landing360/Landing360LoginDossier.tsx'))).toEqual([1, 2, 2, 2]);
  });

  it('seletores CSS dos rodapés acompanham h3 (visual preservado)', () => {
    const impeccableCss = readFileSync(join(landingDir, 'pages/Landing360Impeccable.css'), 'utf8');
    const adaptiveCss = readFileSync(join(landingDir, 'pages/LandingAdaptive.css'), 'utf8');
    const regenerationCss = readFileSync(join(landingDir, 'pages/LandingRegenerationV4.css'), 'utf8');
    expect(impeccableCss).toContain('.lp-ft h3 {');
    expect(adaptiveCss).toContain('.b360-footer-col h3 {');
    expect(adaptiveCss).not.toContain('.b360-footer-col h4');
    expect(regenerationCss).toContain('.b360-adaptive-landing .b360-footer h3 {');
  });
});
