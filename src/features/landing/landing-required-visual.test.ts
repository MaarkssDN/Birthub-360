import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const STAR = '<span aria-hidden="true">*</span>';

describe('landing required visual indication', () => {
  it('10 required fields have aria-hidden asterisk in label', () => {
    const counts = [
      ['./luxury/components/Act6PrivatePortal.tsx', 4],
      ['./pages/Landing360Impeccable.tsx', 3],
      ['./pages/landing360/Landing360Login.tsx', 2],
      ['./pages/landing360/Landing360PublicPage.tsx', 1],
    ] as const;
    let total = 0;
    for (const [file, expected] of counts) {
      const found = read(file).split(STAR).length - 1;
      expect(found).toBe(expected);
      total += found;
    }
    expect(total).toBe(10);
  });

  it('optional company field has no asterisk', () => {
    const src = read('./luxury/components/Act6PrivatePortal.tsx');
    expect(src).toContain('Empresa\n                </label>');
  });
});
