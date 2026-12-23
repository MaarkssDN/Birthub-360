import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('CommandPalette input label', () => {
  it('busca tem nome acessível além do placeholder', () => {
    const src = readFileSync('src/components/ui/CommandPalette.tsx', 'utf8');
    expect(src).toContain('aria-label="Buscar empresa, decisor ou comando"');
  });
});
