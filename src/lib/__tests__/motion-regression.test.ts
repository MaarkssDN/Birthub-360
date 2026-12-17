import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Regressão FIX-MOTION-A11Y (frentes 1–3): transition-all foi eliminado de
// src/**/*.tsx e a guarda do toggle in-app existe no CSS global.
function tsxFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return tsxFiles(path);
    return path.endsWith('.tsx') ? [path] : [];
  });
}

describe('regressão motion/a11y', () => {
  it('nenhum transition-all em src/**/*.tsx', () => {
    const offenders = tsxFiles(join(process.cwd(), 'src')).filter((file) =>
      readFileSync(file, 'utf8').includes('transition-all'),
    );
    expect(offenders).toEqual([]);
  });

  it('nenhum import motion/react (pacote único framer-motion)', () => {
    const offenders = tsxFiles(join(process.cwd(), 'src')).filter((file) =>
      readFileSync(file, 'utf8').includes("from 'motion/react'"),
    );
    expect(offenders).toEqual([]);
  });

  it('sem backdrop-blur-2xl/3xl (custo de pintura)', () => {
    const offenders = tsxFiles(join(process.cwd(), 'src')).filter((file) =>
      /backdrop-blur-(2xl|3xl)/.test(readFileSync(file, 'utf8')),
    );
    expect(offenders).toEqual([]);
  });

  it('dependência motion removida do package.json', () => {
    const pkg = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8'));
    expect(pkg.dependencies?.motion).toBeUndefined();
    expect(pkg.dependencies?.['framer-motion']).toBeDefined();
  });

  it('animate-pulse/bounce/ping sempre com motion-safe', () => {
    const offenders = tsxFiles(join(process.cwd(), 'src')).filter((file) =>
      /(?<!motion-safe:)animate-(pulse|bounce|ping)(?![\w-])/.test(readFileSync(file, 'utf8')),
    );
    expect(offenders).toEqual([]);
  });

  it('outline-none só com foco visível ou alvo não-focável conhecido', () => {
    const allow = ['MainLayout.tsx', 'WhatsAppChatPanel.tsx'];
    const offenders = tsxFiles(join(process.cwd(), 'src')).filter((file) => {
      if (allow.some((name) => file.endsWith(name))) return false;
      return readFileSync(file, 'utf8')
        .split('\n')
        .some((line) => line.includes('outline-none') && !line.includes('focus'));
    });
    expect(offenders).toEqual([]);
  });

  it('transform de hover/active sempre com motion-safe', () => {
    const offenders = tsxFiles(join(process.cwd(), 'src')).filter((file) =>
      /(?<!motion-safe:)(?<!group-)(hover:|active:)-?(scale|translate|rotate)-|(?<!motion-safe:)group-hover:-?(scale|translate|rotate)-/.test(
        readFileSync(file, 'utf8'),
      ),
    );
    expect(offenders).toEqual([]);
  });

  it('animate arbitrario sempre com motion-safe', () => {
    const offenders = tsxFiles(join(process.cwd(), 'src')).filter((file) =>
      /(?<!motion-safe:)(before:|group-hover(\/[\w-]+)?:)animate-\[|(?<![:\w-])animate-\[/.test(
        readFileSync(file, 'utf8'),
      ),
    );
    expect(offenders).toEqual([]);
  });

  it('animacao de entrada decorativa sempre com motion-safe', () => {
    const offenders = tsxFiles(join(process.cwd(), 'src')).filter((file) =>
      /(?<!motion-safe:)(?<![:\w-])animate-(fade-in|fade|slide-up|slide-in-left|scale-in|spin-slow)\b/.test(
        readFileSync(file, 'utf8'),
      ),
    );
    expect(offenders).toEqual([]);
  });

  it('globals.css tem guarda do toggle in-app e reduced-transparency', () => {
    const css = readFileSync(join(process.cwd(), 'src/styles/globals.css'), 'utf8');
    expect(css).toContain('html[data-reduced-motion="true"]');
    expect(css).toContain('prefers-reduced-transparency');
    expect(css).toContain('forced-colors: active');
    expect(css).toContain('@media (prefers-reduced-motion: reduce)');
  });
});
