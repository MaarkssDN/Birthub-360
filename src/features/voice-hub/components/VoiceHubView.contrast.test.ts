import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** Reaceite 01:27 (Lena 65): tema claro legível, pares WCAG AA medidos. */
function luminance(hex: string): number {
  const rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const lin = rgb.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}
function ratio(fg: string, bg: string): number {
  const [hi, lo] = [luminance(fg), luminance(bg)].sort((a, b) => b - a);
  return (hi + 0.05) / (lo + 0.05);
}

const source = readFileSync(
  join(process.cwd(), 'src/features/voice-hub/components/VoiceHubView.tsx'),
  'utf8',
);

describe('VoiceHubView — contraste tema claro (Lena 65)', () => {
  it.each([
    ['slate-900/branco', '#0f172a', '#ffffff'],
    ['slate-600/branco', '#475569', '#ffffff'],
    ['slate-700/slate-50', '#334155', '#f8fafc'],
    ['cyan-700/branco', '#0e7490', '#ffffff'],
    ['amber-800/amber-50', '#92400e', '#fffbeb'],
    ['emerald-700/branco', '#047857', '#ffffff'],
    ['rose-700/branco', '#be123c', '#ffffff'],
    ['violet-700/branco', '#6d28d9', '#ffffff'],
    ['branco/violet-700', '#ffffff', '#6d28d9'],
    ['branco/amber-700', '#ffffff', '#b45309'],
    ['slate-400/slate-950 (dark)', '#94a3b8', '#020617'],
  ])('%s atinge AA texto 4.5:1', (_nome, fg, bg) => {
    expect(ratio(fg, bg)).toBeGreaterThanOrEqual(4.5);
  });

  it('não usa cor de texto clara sem variante dark:', () => {
    for (const bare of ['text-slate-400', 'text-cyan-300', 'text-amber-300']) {
      const usos = source.split(bare).length - 1;
      const comDark = source.split(`dark:${bare}`).length - 1;
      expect(usos).toBe(comDark);
    }
  });

  it('preserva bloqueio fail-closed 503/unknown', () => {
    expect(source).toContain("availability.state === 'not-ready'");
    expect(source).toContain('disabled={voiceUnavailable}');
  });
});
