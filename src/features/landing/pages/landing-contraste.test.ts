import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Gaps id3924: pontas claras dos grad-text no tema claro falhavam AA sobre
// branco (1,25–3,19:1) e 5 textos 9–10px usavam slate invertido
// (light slate-400 = 2,56:1). Correção local Léo 36, lock
// LCK-H30-LANDING-CONTRASTE-FIX-LEO-20261220.

const root = process.cwd();
const css = readFileSync(join(root, 'src/features/landing/pages/Landing360.css'), 'utf8');

function luminance(hex: string): number {
  const channels = [0, 2, 4].map((i) => parseInt(hex.slice(i + 1, i + 3), 16) / 255);
  const [r, g, b] = channels.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastOnWhite(hex: string): number {
  return 1.05 / (luminance(hex) + 0.05);
}

const GRAD_CLASSES = ['grad-text-gold', 'grad-text-blue', 'grad-text-purple', 'grad-text-cyan'];

describe('contraste landing (id3924)', () => {
  it('todas as paradas dos grad-text no claro passam AA texto normal (4,5:1) sobre branco', () => {
    for (const cls of GRAD_CLASSES) {
      const light = css.match(new RegExp(`\\.landing-neon-root \\.${cls} \\{[^}]+\\}`))?.[0] ?? '';
      const stops = [...light.matchAll(/#[0-9a-f]{6}/gi)].map((m) => m[0]);
      expect(stops.length, cls).toBe(3);
      for (const stop of stops) {
        expect(contrastOnWhite(stop), `${cls} ${stop}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('gradiente neon original preservado no dark', () => {
    for (const cls of GRAD_CLASSES) {
      expect(css).toContain(`.dark .landing-neon-root .${cls}`);
    }
    expect(css).toContain('#fde68a');
    expect(css).toContain('#22d3ee');
  });

  it('sem slate invertido nos viewers/PillarRegistry (light slate-600, dark slate-400)', () => {
    const files = [
      'src/features/landing/components/pillars/PillarRegistry.tsx',
      'src/features/landing/components/pillars/viewers/AdminOpsViewer.tsx',
      'src/features/landing/components/pillars/viewers/MercadoViewer.tsx',
    ];
    for (const file of files) {
      const src = readFileSync(join(root, file), 'utf8');
      expect(src, file).not.toContain("isDark ? 'text-slate-500' : 'text-slate-400'");
    }
    // slate-600 (#475569) sobre branco passa AA texto normal
    expect(contrastOnWhite('#475569')).toBeGreaterThanOrEqual(4.5);
  });
});
