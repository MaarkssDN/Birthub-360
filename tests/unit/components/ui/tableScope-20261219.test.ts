import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

describe('table scope marca/catálogo (Tina 39)', () => {
  it('ComparisonTable: recurso é cabeçalho de linha', () => {
    const src = read('src/features/voice-hub/components/landing/ComparisonTable.tsx');
    expect(src).toContain('scope="row"');
    expect(src).not.toMatch(/<td[^>]*>\s*\{row\.feature\}/);
    expect((src.match(/scope="col"/g) ?? []).length).toBe(4);
  });

  it('CompareTable: rótulo scope=row e grupo scope=rowgroup', () => {
    const src = read('src/components/ui/CompareTable.tsx');
    expect(src).toContain('<th scope="row"');
    expect(src).toContain('scope="rowgroup"');
    expect(src).not.toMatch(/<td[^>]*>\{row\.label\}<\/td>/);
  });
});
