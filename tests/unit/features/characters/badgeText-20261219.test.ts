import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const detail = readFileSync('src/features/characters/CharacterDetailPanel.tsx', 'utf8');
const gallery = readFileSync('src/features/characters/CharacterGalleryView.tsx', 'utf8');

describe('badge/status só cor — marca/catálogo (Tina 39)', () => {
  it('dots de estado têm texto sr-only e estado atual marcado, não só cor/title', () => {
    expect(detail).toContain('aria-label="Estados operacionais"');
    expect(detail).toContain("aria-current={exec.operationalState === s ? 'true' : undefined}");
    expect(detail).toContain('(estado atual)');
    expect(detail).not.toMatch(/className="w-2 h-2 rounded-full"\s+style=/);
  });
  it('badge de runtime entra no nome acessível do card', () => {
    expect(gallery).toContain('Status: ${badge.label}. Abrir detalhes.');
    expect(gallery).toContain('{badge.label}');
  });
});
