import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(p, 'utf8');

describe('overscroll-contain primitivos roláveis (id4305)', () => {
  it.each([
    'src/components/ui/Dialog.tsx',
    'src/components/ui/v2/Dialog.tsx',
    'src/components/ui/BottomSheet.tsx',
    'src/components/ui/CommandPalette.tsx',
    'src/components/ui/Drawer.tsx',
  ])('%s contém o encadeamento de rolagem', (file) => {
    expect(read(file)).toContain('overflow-y-auto overscroll-contain');
  });

  it('canvas principal reserva gutter estável', () => {
    const css = read('src/styles/aurora-glass.css');
    expect(css).toMatch(/\.bh-app-canvas\s*\{[^}]*scrollbar-gutter:\s*stable;/s);
  });
});
