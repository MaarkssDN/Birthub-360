import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8');

describe('motion resíduo reduced-motion (id3886)', () => {
  it('VisualState PulseLoader guarda opacity com useReducedMotion', () => {
    const s = read('src/components/ui/VisualState.tsx');
    expect(s).toContain('useReducedMotion');
    expect(s).toContain('reduceMotion ? { opacity: 1 }');
  });
  it('GlowChart glow só pulsa sem reduceMotion', () => {
    const s = read('src/features/analytics/components/GlowChart.tsx');
    expect(s).toContain('useReducedMotion');
    expect(s).toContain('glowPulsing = isCardInView && !reduceMotion');
  });
  it('VoiceCommandWidget barras altura fixa com reduceMotion', () => {
    const s = read('src/components/ui/VoiceCommandWidget.tsx');
    expect(s).toContain('useReducedMotion');
    expect(s).toContain('reduceMotion');
    expect(s).toContain("{ height: `${height * 20}px` }");
  });
});
