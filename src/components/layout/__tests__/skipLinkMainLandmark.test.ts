import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Skip link / landmark <main> do shell (Noa 31, 18/12/2026): toda rota
 * /app/* passa pelo MainLayout, que renderiza o SkipLink (WCAG 2.4.1) e o
 * único <main id="main-content" tabIndex={-1}>. Tela de /app não pode
 * renderizar outro <main> aninhado — duplicaria o landmark e o alvo do
 * skip link deixaria de ser único. CommercialIntelligenceHub fazia isso.
 */
const here = dirname(fileURLToPath(import.meta.url));
const read = (rel: string) =>
  readFileSync(join(here, rel), 'utf8')
    // Comentários citam <main> em prosa; só JSX conta.
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');

describe('shell /app — skip link e landmark main únicos', () => {
  it('MainLayout renderiza SkipLink e main#main-content focável', () => {
    const layout = read('../MainLayout.tsx');
    expect(layout).toContain('<SkipLink />');
    expect(layout).toMatch(/<main\s+id="main-content"/);
    expect(layout).toContain('tabIndex={-1}');
    // Um só <main> no shell.
    expect(layout.match(/<main[\s>]/g)).toHaveLength(1);
  });

  it('alvo padrão do SkipLink é main-content (casa com o id do shell)', () => {
    const skip = read('../../a11y/SkipLink.tsx');
    expect(skip).toContain("targetId = 'main-content'");
  });

  it('CommercialIntelligenceHub (rota /app) não aninha outro <main>', () => {
    const hub = read(
      '../../../features/commercial-intelligence/components/CommercialIntelligenceHub.tsx',
    );
    expect(hub).not.toMatch(/<main[\s>]/);
    expect(hub).not.toContain('</main>');
  });
});
