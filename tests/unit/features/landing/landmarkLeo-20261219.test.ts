import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

describe('landmarks landing (Léo 36, 2026-12-19)', () => {
  it('luxury: um único <main> envolvendo os atos, header/footer fora dele', () => {
    const src = read('src/features/landing/luxury/LuxuryLandingPage.tsx');
    expect(src.match(/<main>/g)).toHaveLength(1);
    expect(src.indexOf('<LuxuryHeaderHUD')).toBeLessThan(src.indexOf('<main>'));
    expect(src.indexOf('</main>')).toBeLessThan(src.indexOf('<LuxuryFooter'));
    expect(src.indexOf('<Act1Hero')).toBeGreaterThan(src.indexOf('<main>'));
    expect(src.indexOf('<Act6PrivatePortal')).toBeLessThan(src.indexOf('</main>'));
  });

  it('luxury: nav do HUD nomeada', () => {
    const src = read('src/features/landing/luxury/components/LuxuryHeaderHUD.tsx');
    expect(src).toContain('<nav aria-label="Navegação principal"');
  });

  it('v2: um único <main> entre header e footer', () => {
    const src = read('src/features/landing/v2/Landing360V2.tsx');
    expect(src.match(/<main>/g)).toHaveLength(1);
    expect(src.indexOf('</header>')).toBeLessThan(src.indexOf('<main>'));
    expect(src.indexOf('</main>')).toBeLessThan(src.indexOf('<footer'));
  });
});
