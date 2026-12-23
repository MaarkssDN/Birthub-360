import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const gallery = readFileSync('src/features/characters/CharacterGalleryView.tsx', 'utf8');

describe('busca do catálogo — label e resultados anunciados (Tina 39)', () => {
  it('campo de busca tem label acessível e descreve a região de resultados', () => {
    expect(gallery).toContain('type="search"');
    expect(gallery).toContain('aria-label="Buscar personagem"');
    expect(gallery).toContain('aria-describedby="character-search-results"');
    expect(gallery).toContain('aria-label="Filtrar por camada"');
    expect(gallery).toContain('aria-label="Filtrar por status de runtime"');
  });

  it('contagem de resultados (incl. zero) é anunciada via live region polite', () => {
    expect(gallery).toContain('id="character-search-results"');
    expect(gallery).toContain('role="status" aria-live="polite"');
    expect(gallery).toContain('personagem(ns) encontrado(s) para a busca e os filtros atuais.');
    expect(gallery).toContain(
      'Nenhum personagem encontrado para a busca e os filtros atuais.',
    );
    expect(gallery).toContain('${filtered.length}');
  });
});
