import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8');
const levels = (src: string) =>
  [...src.matchAll(/<(?:motion\.)?h([1-6])[\s>]/g)].map((m) => Number(m[1]));
const noSkip = (src: string) => {
  const lv = levels(src);
  return lv.every((l, i) => i === 0 || l <= lv[i - 1] + 1);
};

describe('hierarquia de headings da landing (Leo 36)', () => {
  it('Act4: h2 da seção seguido de h3 nos painéis, sem salto para h4', () => {
    const src = read('src/features/landing/luxury/components/Act4TacticalEngine.tsx');
    expect(levels(src)).toEqual([2, 3, 3]);
    expect(noSkip(src)).toBe(true);
  });

  it('Impeccable: h1 único e footer em h3 após h2 do CTA', () => {
    const src = read('src/features/landing/pages/Landing360Impeccable.tsx');
    expect(levels(src).filter((l) => l === 1)).toHaveLength(1);
    expect(src).not.toContain('<h4>');
    expect(noSkip(src)).toBe(true);
    expect(read('src/features/landing/pages/Landing360Impeccable.css')).toContain('.lp-ft h3 {');
  });

  it('Login: título do painel SSO em h3 sob o h2 do cockpit', () => {
    const src = read('src/features/landing/pages/landing360/Landing360Login.tsx');
    expect(src).toContain('Single Sign-On Corporativo');
    expect(src).not.toContain('<h4');
    expect(noSkip(src)).toBe(true);
  });
});
