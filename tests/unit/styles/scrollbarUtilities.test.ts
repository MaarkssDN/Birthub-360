import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const globals = readFileSync(resolve(process.cwd(), 'src/styles/globals.css'), 'utf8');

describe('utilitários de scrollbar (id4281)', () => {
  it('define as classes usadas em src que eram mortas', () => {
    for (const name of [
      'custom-scrollbar',
      'scrollbar-none',
      'scrollbar-hide',
      'no-scrollbar',
      'scrollbar-thin',
      'scrollbar-thumb-*',
      'scrollbar-track-*',
    ]) {
      expect(globals).toContain(`@utility ${name} {`);
    }
  });

  it('esconde a barra nos utilitários none/hide (webkit + Firefox)', () => {
    const none = globals.slice(globals.indexOf('@utility scrollbar-none'));
    expect(none).toContain('scrollbar-width: none');
    expect(none).toContain('&::-webkit-scrollbar');
    expect(none).toContain('display: none');
  });

  it('thumb/track resolvem cor do tema e compõem scrollbar-color', () => {
    expect(globals).toContain('--scrollbar-thumb-color: --value(--color-*)');
    expect(globals).toContain('--scrollbar-track-color: --value(--color-*)');
    expect(globals).toContain('var(--scrollbar-track-color, transparent)');
  });

  it('Firefox global: scrollbar-width/color fora da Sidebar', () => {
    const base = globals.slice(globals.indexOf('@layer base'));
    expect(base).toContain('scrollbar-width: thin');
    expect(base).toContain(
      'scrollbar-color: color-mix(in srgb, var(--ink) 28%, transparent) transparent',
    );
  });
});
