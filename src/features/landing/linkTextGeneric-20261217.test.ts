import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Varredura de texto genérico de link (Tina 39): landing/marca não têm
// "clique aqui"/"saiba mais" em links. O gap era o texto repetido
// "Inspecionar impacto/capacidades" em <article> não interativos da página
// pública — affordance visual sem destino; leitor de tela não deve anunciá-la
// como ação. O botão de pilar, interativo, mantém aria-label contextual.
const file = 'src/features/landing/pages/landing360/Landing360PublicPage.tsx';

describe('texto genérico de ação na landing (Tina 39)', () => {
  it('cards não interativos não anunciam "Inspecionar" como ação', () => {
    const source = readFileSync(file, 'utf8');
    const decorative = source.match(/<div className="b360-card-action" aria-hidden="true">/g);
    expect(decorative).toHaveLength(6);
    expect(source).not.toContain('<div className="b360-card-action">');
  });

  it('botão de pilar mantém nome acessível contextual', () => {
    const source = readFileSync(file, 'utf8');
    expect(source).toContain('aria-label={`Inspecionar capacidades: ${pillar.title}`}');
  });
});
