import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Contraste AA (texto normal 4,5:1) — gaps do levantamento id3924:
// botão login em gradiente claro e placeholders do login/Act6.
function luminance(hex: string): number {
  const h = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  const f = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const login = readFileSync(
  join(process.cwd(), 'src/features/landing/pages/landing360/Landing360Login.tsx'),
  'utf8',
);
const act6 = readFileSync(
  join(process.cwd(), 'src/features/landing/luxury/components/Act6PrivatePortal.tsx'),
  'utf8',
);

describe('login contraste (id3924)', () => {
  it('paradas do gradiente claro dos botões têm AA com texto branco', () => {
    for (const stop of ['#075985', '#0369A1', '#0C4A6E']) {
      expect(contrast('#FFFFFF', stop)).toBeGreaterThanOrEqual(4.5);
    }
    // nenhuma parada clara reprovada resta nos botões
    expect(login).not.toMatch(/(?<!dark:)to-\[#00D4FF\]/);
    expect(login).not.toMatch(/(?<!dark:)via-\[#0284C7\]/);
    expect(login).toContain('from-[#075985] to-[#0369A1]');
    expect(login).toContain('from-[#075985] via-[#0369A1] to-[#075985]');
    // dark preservado: texto escuro sobre ciano
    expect(contrast('#041C32', '#00D4FF')).toBeGreaterThanOrEqual(4.5);
    expect(login).toContain('dark:from-[#00D4FF] dark:via-[#38BDF8] dark:to-[#00D4FF]');
  });

  it('placeholder login AA no claro e no escuro', () => {
    // slate-500 sobre branco/slate-50; slate-400 sobre fundos escuros dos campos
    expect(contrast('#64748B', '#FFFFFF')).toBeGreaterThanOrEqual(4.5);
    expect(contrast('#64748B', '#F8FAFC')).toBeGreaterThanOrEqual(4.5);
    expect(contrast('#94A3B8', '#070D18')).toBeGreaterThanOrEqual(4.5);
    expect(contrast('#94A3B8', '#0F172A')).toBeGreaterThanOrEqual(4.5);
    expect(login).not.toMatch(/(?<!dark:)placeholder:text-slate-400/);
    expect(login).not.toContain('dark:placeholder:text-slate-500');
    expect(login.match(/placeholder:text-slate-500 dark:placeholder:text-slate-400/g)).toHaveLength(
      4,
    );
  });

  it('placeholder Act6 white/60 em vez de white/30', () => {
    expect(act6).toContain('placeholder:text-white/60');
    expect(act6).not.toContain('placeholder:text-white/30');
    // composto aproximado de white/60 sobre fundo quase preto
    expect(contrast('#999999', '#0A0A0A')).toBeGreaterThanOrEqual(4.5);
  });
});
