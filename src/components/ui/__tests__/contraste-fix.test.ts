import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Gaps de contraste id3758 (Célia 33, LCK-H30-CONTRASTE-FIX-CELIA-20261220).
const read = (name: string) =>
  readFileSync(join(process.cwd(), 'src/components/ui', name), 'utf8');

function luminance(hex: string): number {
  const rgb = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const lin = rgb.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}
const ratio = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

describe('contraste gaps id3758', () => {
  it('PricingSection: toggle inativo slate-600 (AA sobre slate-200)', () => {
    const src = read('PricingSection.tsx');
    expect(src).not.toContain("'text-slate-500 hover:text-slate-900");
    expect(src.match(/'text-slate-600 hover:text-slate-900/g)).toHaveLength(2);
    // slate-600 #475569 sobre slate-200 #e2e8f0
    expect(ratio('475569', 'e2e8f0')).toBeGreaterThanOrEqual(4.5);
  });

  it('HeroMockup: título/URL slate-600, sem slate-400/500 no claro', () => {
    const src = read('HeroMockup.tsx');
    expect(src).not.toMatch(/(?<!dark:)text-slate-(400|500)\b/);
    expect(src).toContain('bg-black/5 dark:bg-white/5 text-slate-600');
  });

  it('ModuleAgentWidget: placeholder /60 em vez de /30', () => {
    const src = read('ModuleAgentWidget.tsx');
    expect(src).toContain('placeholder-[#F8F9FF]/60');
    expect(src).not.toContain('placeholder-[#F8F9FF]/30');
  });

  it('AiReasoningVisualizer: passo futuro sem opacity-50 sobre ink-2', () => {
    const src = read('AiReasoningVisualizer.tsx');
    expect(src).not.toContain('text-ink-2 opacity-50');
    expect(src).toContain(": 'text-ink-2'");
  });
});
