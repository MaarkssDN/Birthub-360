import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const source = readFileSync(
  'src/features/landing/pages/landing360/Landing360PublicPage.tsx',
  'utf8',
);

describe('landing articles problem/platform (id4373)', () => {
  it('problem articles have an accessible name matching the final title', () => {
    for (const title of [
      'Chega de silos operacionais',
      'Decisões no tempo certo',
      'Nenhuma oportunidade no escuro',
    ]) {
      expect(source).toContain(
        `<article className="b360-problem-card" aria-label="${title}">`,
      );
    }
  });

  it('platform articles are labelled by their h3', () => {
    for (const id of [
      'plataforma-dados-titulo',
      'plataforma-diagnostico-titulo',
      'plataforma-execucao-titulo',
    ]) {
      expect(source).toContain(`aria-labelledby="${id}"`);
      expect(source).toContain(`<h3 id="${id}">`);
    }
  });

  it('no inert card action inside articles; real pillar button keeps its action', () => {
    expect(source).not.toContain('<div className="b360-card-action">');
    expect(source).toContain('<span className="b360-card-action">');
    expect(source).toContain('aria-label={`Inspecionar capacidades: ${pillar.title}`}');
  });
});
