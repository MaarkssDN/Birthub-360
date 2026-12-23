import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const files = [
  'Dialog.tsx',
  'Drawer.tsx',
  'Alert.tsx',
  'Toaster.tsx',
  'AIContextPopover.tsx',
  'v2/Dialog.tsx',
];

describe('botões fechar target size mínimo 44px', () => {
  it.each(files)('%s: botão fechar h-11 w-11, sem fechar h-8 w-8', (file) => {
    const source = readFileSync(join(process.cwd(), 'src/components/ui', file), 'utf8');
    expect(source).toContain('h-11 w-11');
    // wells de ícone decorativos podem manter h-8 w-8; o botão fechar não
    const closeLines = source
      .split('\n')
      .filter((line) => line.includes('hover:text-ink') && line.includes('place-items-center'));
    expect(closeLines.length).toBeGreaterThan(0);
    for (const line of closeLines) {
      expect(line).toContain('h-11 w-11');
      expect(line).not.toContain('h-8 w-8');
    }
  });
});
