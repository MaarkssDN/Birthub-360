import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const source = readFileSync(
  'src/features/landing/pages/landing360/Landing360PublicPage.tsx',
  'utf8',
);

const sections = [
  'destaques',
  'problema',
  'plataforma',
  'fluxo',
  'ia',
  'ecossistema',
  'provas-sociais',
  'demonstracao',
];

describe('landing region landmarks (id4356)', () => {
  it('nomeia as seções principais ancoradas via aria-labelledby', () => {
    for (const id of sections) {
      expect(source).toContain(`id="${id}"`);
      expect(source).toContain(`aria-labelledby="${id}-titulo"`);
    }
  });

  it('cada aria-labelledby aponta para um h2 existente com esse id', () => {
    for (const id of sections) {
      expect(source).toMatch(new RegExp(`<h2 id="${id}-titulo"[\\s>]`));
    }
  });

  it('não nomeia a CTA final (evita landmark demais)', () => {
    expect(source).toContain('<section className="b360-final-cta">');
  });
});
