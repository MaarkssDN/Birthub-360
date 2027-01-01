import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const src = readFileSync('src/features/landing/pages/Landing360Impeccable.tsx', 'utf8');

describe('links da landing com nome acessível diferenciado (id3852)', () => {
  it('Segurança do header e do rodapé têm nomes distintos por destino', () => {
    // Merge com scrollspy2: âncora multilinha com aria-current/onClick;
    // o nome acessível diferenciado do patch links é mantido.
    expect(src).toContain('href="#security"');
    expect(src).toContain('aria-label="Segurança da plataforma"');
    expect(src).toMatch(
      /<a href="\/security" aria-label="Política de segurança">\s*Segurança\s*<\/a>/,
    );
    expect(src).not.toContain('<a href="#security">Segurança</a>');
    expect(src).not.toContain('<a href="/security">Segurança</a>');
  });

  it('Sobre indica a empresa fora do contexto do rodapé', () => {
    expect(src).toMatch(
      /<a href="\/about" aria-label="Sobre a Birth Hub 360°">\s*Sobre\s*<\/a>/,
    );
  });

  it('destinos não foram alterados nem rotas inventadas', () => {
    expect(src).toContain('href="#security"');
    expect(src).toContain('href="/security"');
    expect(src).toContain('href="/about"');
  });
});
