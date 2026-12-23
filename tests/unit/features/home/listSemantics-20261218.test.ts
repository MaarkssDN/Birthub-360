import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const views = readFileSync('src/features/home/CentralModulesHomeViews.tsx', 'utf8');
const panel = readFileSync('src/features/characters/CharacterDetailPanel.tsx', 'utf8');

describe('list semantics marca/catálogo (Tina 39)', () => {
  it('chips de features são ul/li nos 3 sítios do catálogo de módulos', () => {
    expect(views.match(/<ul[^>]*aria-label="Recursos principais"/g)).toHaveLength(3);
    expect(views).not.toMatch(/theme\.features\.slice\([^)]*\)\.map\(\(feat, idx\) => \(\s*<span/);
  });

  it('capacidades do personagem são ul/li', () => {
    expect(panel).toMatch(/<ul[^>]*aria-label="Capacidades"/);
    expect(panel).not.toMatch(/capabilities\.map\(\(cap\) => \(\s*<span/);
  });
});
