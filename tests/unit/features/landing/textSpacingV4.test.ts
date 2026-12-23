import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// WCAG 1.4.12 (id4159): line-height/letter-spacing/word-spacing do usuário
// precisam poder sobrescrever o autor — !important nessas propriedades
// bloqueia o override (bookmarklet/folha do usuário sem !important maior).
const css = readFileSync(
  'src/features/landing/pages/LandingRegenerationV4.css',
  'utf8',
);

describe('text spacing LandingRegenerationV4 (id4159)', () => {
  it('nenhuma propriedade de spacing com !important', () => {
    expect(css).not.toMatch(
      /(line-height|letter-spacing|word-spacing)\s*:[^;{}]*!important/,
    );
  });

  it('valores de spacing do autor preservados sem !important', () => {
    for (const decl of [
      'letter-spacing: 0.24em;',
      'line-height: 1.15;',
      'letter-spacing: -0.025em;',
      'line-height: 1.1;',
      'line-height: 1.14;',
      'line-height: 1.65;',
      'letter-spacing: 0.08em;',
      'line-height: 1.25;',
      'letter-spacing: -0.015em;',
      'line-height: 1.38;',
      'line-height: 1.2;',
    ]) {
      expect(css).toContain(decl);
    }
  });

  it('!important fora de spacing segue intacto (escopo cirúrgico)', () => {
    expect(css).toContain('color-scheme: dark !important;');
    expect(css).toContain('font-size: 12px !important;');
  });
});
