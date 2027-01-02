import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('./brand-accents.css', import.meta.url), 'utf8');

/** Luminância relativa WCAG 2.x de um hex #rrggbb (sem #). */
function luminance(hex: string): number {
  const channels = [0, 2, 4].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255);
  const [r, g, b] = channels.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [la, lb] = [luminance(a), luminance(b)];
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** color-mix(in srgb, #hex P%, black) — mesmo cálculo do navegador. */
function mixWithBlack(hex: string, percent: number): string {
  return [0, 2, 4]
    .map((i) => Math.round(Number.parseInt(hex.slice(i, i + 2), 16) * (percent / 100)))
    .map((v) => v.toString(16).padStart(2, '0'))
    .join('');
}

const ROLES = ['primary', 'ai', 'highlight'] as const;
// Papel -> [hex da marca, % do -text no tema claro]
const ROLE_COLORS: Record<(typeof ROLES)[number], [string, number]> = {
  primary: ['00d4ff', 53],
  ai: ['ff2d9b', 72],
  highlight: ['ffc107', 50],
};

describe('tokens de acento por papel (33 Célia)', () => {
  it('define os 3 papéis da marca com todas as variantes', () => {
    for (const role of ROLES) {
      for (const suffix of ['', '-text', '-soft', '-border', '-on']) {
        expect(css, `--accent-${role}${suffix}`).toContain(`--accent-${role}${suffix}:`);
        expect(css, `@theme --color-accent-${role}${suffix}`).toContain(
          `--color-accent-${role}${suffix}: var(--accent-${role}${suffix});`,
        );
      }
    }
    expect(css).toContain('--brand-cyan: var(--neon-blue, #00d4ff);');
    expect(css).toContain('--brand-pink: var(--neon-pink, #ff2d9b);');
    expect(css).toContain('--brand-gold: var(--neon-gold, #ffc107);');
  });

  it('não reintroduz roxo genérico nem sobrescreve token legado', () => {
    expect(css).not.toMatch(/(violet|purple)-[0-9]/i);
    expect(css).not.toMatch(/#(8b5cf6|a855f7|7c3aed|9333ea)/i);
    expect(css).not.toMatch(/--(iris|accent-violet|nav-c-violet|title-color-violet)\s*:/);
  });

  it('não toca nas fontes de marca Sora/Inter/IBM Plex Mono', () => {
    expect(css).not.toMatch(/font-family\s*:/);
    expect(css).not.toMatch(/@font-face/);
  });

  it('-text passa AA (>= 4.5:1) no claro sobre --bg e sobre branco', () => {
    for (const role of ROLES) {
      const [hex, percent] = ROLE_COLORS[role];
      const text = mixWithBlack(hex, percent);
      expect(contrast(text, 'f0efe9'), `${role} sobre --bg`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(text, 'ffffff'), `${role} sobre branco`).toBeGreaterThanOrEqual(4.5);
      // A fórmula declarada no CSS é a mesma que foi calculada aqui.
      expect(css).toContain(`--accent-${role}-text: color-mix(in srgb, var(--brand-`);
      expect(css).toContain(`${percent}%, black);`);
    }
  });

  it('-text passa AA no escuro (neon sobre #14141a) e -on sobre sólido neon', () => {
    for (const role of ROLES) {
      const [hex] = ROLE_COLORS[role];
      expect(contrast(hex, '14141a'), `${role} escuro`).toBeGreaterThanOrEqual(4.5);
      expect(contrast('0b132b', hex), `${role} -on`).toBeGreaterThanOrEqual(4.5);
    }
    expect(css).toMatch(/\.dark\s*\{[^}]*--accent-ai-text: var\(--brand-pink\);/s);
  });
});
