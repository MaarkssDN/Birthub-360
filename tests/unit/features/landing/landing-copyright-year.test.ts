import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * Copyright da landing com ano dinâmico (id4415): nenhuma variante fixa o
 * ano (Impeccable estava em 2024, Luxury/principal em 2026); o ano exibido
 * vem de `new Date().getFullYear()` dentro de `<time dateTime>`.
 */
const FILES = [
  'src/features/landing/luxury/components/LuxuryFooter.tsx',
  'src/features/landing/pages/Landing360Impeccable.tsx',
  'src/features/landing/pages/landing360/Landing360Footer.tsx',
  'src/features/landing/v2/Landing360V2.tsx',
];

describe('landing copyright year', () => {
  it.each(FILES)('%s usa ano dinâmico, sem ano fixo no ©', (file) => {
    const src = readFileSync(file, 'utf8');
    expect(src).toContain('new Date().getFullYear()');
    expect(src).not.toMatch(/©\s*20\d{2}/);
  });

  it('variantes corrigidas expõem o ano em <time dateTime>', () => {
    for (const file of FILES.slice(0, 3)) {
      const src = readFileSync(file, 'utf8');
      expect(src).toContain('<time dateTime={String(new Date().getFullYear())}>');
    }
  });
});
