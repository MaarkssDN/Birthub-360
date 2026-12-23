import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const carousel = readFileSync('src/components/ui/Carousel.tsx', 'utf8');
const navbar = readFileSync('src/components/ui/FloatingNavbar.tsx', 'utf8');

describe('alvo mínimo 44px — Carousel e FloatingNavbar (Célia 33)', () => {
  it('setas do Carousel têm h-11 w-11', () => {
    expect(carousel.match(/flex h-11 w-11/g)).toHaveLength(2);
    expect(carousel).not.toContain('flex h-9 w-9');
  });

  it('botões tema e menu da FloatingNavbar têm w-11 h-11', () => {
    expect(navbar.match(/w-11 h-11 rounded-full/g)).toHaveLength(2);
  });

  it('link do logo tem min-h-11', () => {
    expect(navbar).toContain('flex min-h-11 items-center');
  });
});
