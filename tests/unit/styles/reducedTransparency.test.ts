import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// Camada prefers-reduced-transparency (id4232): tokens glass solidificam
// na origem e o backdrop-filter some; fora do modo reduce, nada muda.
const css = readFileSync(resolve(process.cwd(), 'src/styles/aurora-glass.css'), 'utf8');

function reducedTransparencyBlock(): string {
  const start = css.indexOf('@media (prefers-reduced-transparency: reduce)');
  expect(start).toBeGreaterThan(-1);
  return css.slice(start);
}

describe('prefers-reduced-transparency', () => {
  it('solidifica os tokens glass em claro e escuro', () => {
    const block = reducedTransparencyBlock();
    expect(block).toContain(':root,');
    expect(block).toContain('.dark {');
    expect(block).toContain('--glass-tint: var(--surface);');
    expect(block).toContain('--glass-tint-strong: var(--surface-elevated);');
    expect(block).toContain('--glass-tint-subtle: var(--surface);');
    expect(block).toContain('--glass-border: var(--line-strong);');
    // Nenhum tint translúcido sobrevive dentro da camada.
    expect(block).not.toMatch(/--glass-tint[-\w]*:[^;]*transparent/);
  });

  it('remove o backdrop-filter das superfícies de vidro e do scrim', () => {
    const block = reducedTransparencyBlock();
    for (const selector of [
      '.aurora-glass,',
      '.aurora-glass-strong,',
      '.aurora-glass-subtle,',
      '.aurora-glass-pop,',
      '.aurora-scrim,',
      '.bh-platform-card,',
      '.bh-module-rail,',
      '.bh-module-panel,',
      '.bh-topbar,',
    ]) {
      expect(block).toContain(selector);
    }
    expect(block).toContain('backdrop-filter: none;');
    expect(block).toContain('-webkit-backdrop-filter: none;');
  });

  it('scrim e overlay ficam mais opacos que o padrão', () => {
    const block = reducedTransparencyBlock();
    expect(block).toContain('--scrim-default: color-mix(in srgb, var(--lux-obsidian, #0d0d0d) 82%, transparent);');
    expect(block).toContain('--overlay: rgba(11, 19, 43, 0.8);');
    expect(block).toContain('--overlay: rgba(13, 13, 13, 0.94);');
  });
});
