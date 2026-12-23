import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const src = readFileSync('src/components/ui/Pagination.tsx', 'utf8');

describe('Pagination jump a11y (id4027)', () => {
  it('não navega no blur do input de salto', () => {
    expect(src).not.toContain('onBlur={handleJumpSubmit}');
    expect(src).toContain('onSubmit={handleJumpSubmit}');
  });
  it('botão Pular visível ao focar', () => {
    expect(src).toContain('sr-only focus:not-sr-only');
  });
  it('alvos de navegação com min 44px', () => {
    expect(src.match(/min-h-11 min-w-11/g)?.length).toBeGreaterThanOrEqual(4);
  });
});
