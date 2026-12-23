import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('CommandPalette focus visible', () => {
  it('busca sem outline tem anel focus-within no contêiner', () => {
    const src = readFileSync('src/components/ui/CommandPalette.tsx', 'utf8');
    expect(src).toContain('outline-none');
    expect(src).toContain('focus-within:ring-2');
    expect(src).toContain('focus-within:ring-focus-ring');
  });
});
