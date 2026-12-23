import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Rotas públicas sem shell protegido (id3837): cada tela deve renderizar
 * SkipLink + um único <main id="main-content" tabIndex={-1}> por estado.
 * PublicBookingPage tem 4 estados mutuamente exclusivos
 * (loading/erro/sucesso/formulário), logo 4 pares no arquivo.
 */
const cases: Array<[string, string, number]> = [
  ['PrivacyPolicy (/privacy)', 'src/pages/PrivacyPolicy.tsx', 1],
  ['TermsOfUse (/terms)', 'src/pages/TermsOfUse.tsx', 1],
  ['DsrShell (DSR verificar/acompanhamento)', 'src/features/lgpd/pages/dsrShared.tsx', 1],
  ['PublicBookingPage (/book/:slug)', 'src/features/calendar/components/PublicBookingPage.tsx', 4],
];

describe('SkipLink + main nas rotas públicas (privacy/terms/DSR/book)', () => {
  for (const [name, file, pairs] of cases) {
    it(`${name}: ${pairs} par(es) SkipLink/main#main-content`, () => {
      const source = readFileSync(resolve(process.cwd(), file), 'utf8');
      expect(source).toContain("components/a11y/index.js");
      expect(source.match(/<SkipLink \/>/g)).toHaveLength(pairs);
      expect(source.match(/<main\b/g)).toHaveLength(pairs);
      expect(source.match(/id="main-content"/g)).toHaveLength(pairs);
      expect(source.match(/tabIndex=\{-1\}/g)).toHaveLength(pairs);
      expect(source.match(/<\/main>/g)).toHaveLength(pairs);
      // SkipLink antes do main (primeiro elemento focável).
      expect(source.indexOf('<SkipLink />')).toBeLessThan(source.indexOf('<main'));
    });
  }

  it('nenhum main aninhado/duplicado simultâneo nos arquivos do subconjunto', () => {
    for (const [, file] of cases) {
      const source = readFileSync(resolve(process.cwd(), file), 'utf8');
      // Sem <main> dentro de outro <main> no mesmo estado: aberturas e
      // fechamentos alternam (booking: estados exclusivos em sequência).
      const tokens = [...source.matchAll(/<main\b|<\/main>/g)].map((m) => m[0]);
      let depth = 0;
      for (const token of tokens) {
        depth += token.startsWith('</') ? -1 : 1;
        expect(depth).toBeGreaterThanOrEqual(0);
        expect(depth).toBeLessThanOrEqual(1);
      }
      expect(depth).toBe(0);
    }
  });
});
