import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const source = readFileSync(
  path.resolve(process.cwd(), 'src/features/voice-hub/pages/LandingInnovative.tsx'),
  'utf8',
);

describe('LandingInnovative (/landing-new) — hierarquia de headings', () => {
  it('tem um único h1, o do hero', () => {
    const h1Openings = source.match(/<h1[\s>]/g) ?? [];
    expect(h1Openings).toHaveLength(1);
    expect(source).toContain(
      '<h1 className="text-5xl md:text-7xl lg:text-8xl font-bold tracking-tight text-slate-950 dark:text-white font-display">',
    );
  });

  it('marca do header não é heading (p, sem h1 duplicado)', () => {
    expect(source).toContain(
      '<p className="text-lg font-bold tracking-tight text-slate-950 dark:text-white font-display">',
    );
    expect(source).not.toContain(
      '<h1 className="text-lg font-bold tracking-tight text-slate-950 dark:text-white font-display">',
    );
  });
});
