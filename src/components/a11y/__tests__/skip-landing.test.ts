import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Rotas públicas restantes (id3837): landing/login/reset/landing-new.
 * Cada tela deve renderizar SkipLink + um único
 * <main id="main-content" tabIndex={-1}>.
 * Landing360 cobre /, /welcome e /login (initialScreen) e delega o modo
 * luxury à LuxuryLandingPage; Landing360V2 cobre / e /welcome atrás da
 * flag design.newLanding.
 */
const cases: Array<[string, string]> = [
  ['Landing360 (/ /welcome /login)', 'src/features/landing/pages/Landing360.tsx'],
  ['Landing360V2 (/ /welcome flag)', 'src/features/landing/v2/Landing360V2.tsx'],
  ['LuxuryLandingPage (?mode=luxury)', 'src/features/landing/luxury/LuxuryLandingPage.tsx'],
  ['LandingInnovative (/landing-new)', 'src/features/voice-hub/pages/LandingInnovative.tsx'],
  ['ResetPasswordScreen (/reset-password)', 'src/features/auth/components/ResetPasswordScreen.tsx'],
];

describe('SkipLink + main nas rotas landing/login/reset/landing-new', () => {
  for (const [name, file] of cases) {
    it(`${name}: 1 par SkipLink/main#main-content`, () => {
      const source = readFileSync(resolve(process.cwd(), file), 'utf8');
      expect(source).toContain('components/a11y/index.js');
      expect(source.match(/<SkipLink \/>/g)).toHaveLength(1);
      expect(source.match(/<main\b/g)).toHaveLength(1);
      expect(source.match(/id="main-content"/g)).toHaveLength(1);
      expect(source.match(/tabIndex=\{-1\}/g)).toHaveLength(1);
      expect(source.match(/<\/main>/g)).toHaveLength(1);
      // SkipLink antes do main (primeiro elemento focável).
      expect(source.indexOf('<SkipLink />')).toBeLessThan(source.indexOf('<main'));
    });
  }
});
