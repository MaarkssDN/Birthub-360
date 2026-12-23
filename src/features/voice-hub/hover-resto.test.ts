import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

describe('hover-only resto ganha equivalente de foco (id3933 itens 5-7)', () => {
  it('Organization: overlay Trocar Imagem visível com focus-within no pai focável', () => {
    const src = read('./pages/Dashboard/Organization.tsx');
    expect(src).toContain('opacity-0 hover:opacity-100 group-focus-within:opacity-100');
    expect(src).toContain('group border-2 border-dashed');
    expect(src).toContain('focus-visible:ring-2');
  });

  it('AgentOS: metadados Latência/Tokens/Modelo sempre visíveis, sem hover-only', () => {
    const src = read('./pages/Dashboard/AgentOS.tsx');
    expect(src).toContain('Latência: 320ms');
    expect(src).not.toContain('opacity-0 group-hover:opacity-100');
  });

  it('CinematicFX: card ativo também por foco de teclado', () => {
    const src = read('../landing/components/CinematicFX.tsx');
    expect(src).toContain('onFocus={() => setHoveredIdx(i)}');
    expect(src).toContain('onBlur={() => setHoveredIdx(null)}');
  });
});
