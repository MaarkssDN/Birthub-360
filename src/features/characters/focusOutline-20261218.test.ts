import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Varredura outline-none sem focus-visible (Tina 39, marca/catálogo):
// marca (src/components/brand) sem outline-none; catálogo de personagens
// tinha busca/selects/missão só com focus:border — a utility
// focus:outline-none vence o baseline :focus-visible do globals por
// especificidade, então o anel precisa ser explícito.
const outlineLines = (file: string) =>
  readFileSync(file, 'utf8')
    .split('\n')
    .filter((line) => line.includes('outline-none'));

describe('outline-none marca/catálogo (Tina 39)', () => {
  it('catálogo de personagens: todo outline-none tem anel de foco', () => {
    for (const file of [
      'src/features/characters/CharacterGalleryView.tsx',
      'src/features/characters/CharacterDetailPanel.tsx',
    ]) {
      const lines = outlineLines(file);
      expect(lines.length).toBeGreaterThan(0);
      for (const line of lines) {
        expect(line).toMatch(/focus(-visible)?:ring-2/);
      }
    }
  });

  it('busca, selects e missão ganham focus-visible:ring-brand', () => {
    const gallery = readFileSync('src/features/characters/CharacterGalleryView.tsx', 'utf8');
    const detail = readFileSync('src/features/characters/CharacterDetailPanel.tsx', 'utf8');
    const ring = 'focus-visible:ring-2 focus-visible:ring-brand';
    expect(gallery.split(ring)).toHaveLength(4); // 3 ocorrências
    expect(detail.split(ring)).toHaveLength(2); // 1 ocorrência
  });
});
