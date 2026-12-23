import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (file: string) =>
  readFileSync(join(process.cwd(), 'src/components/ui', file), 'utf8');

describe('Restantes target size mínimo 44px (id3681)', () => {
  it('Toggle: alvo 44x44 com trilho visual h-6 w-11 preservado', () => {
    const source = read('Toggle.tsx');
    expect(source).toContain("container: 'h-11 w-11'");
    expect(source).toContain("track: 'h-6 w-11'");
    expect(source).toContain("thumb: 'h-5 w-5 bg-white shadow-sm'");
    expect(source).toContain('x: checked ? 20 : 0');
  });

  it('BugReportButton: w-11 h-11 e tooltip deslocado right-14', () => {
    const source = read('BugReportButton.tsx');
    expect(source).toContain('justify-center w-11 h-11 rounded-xl');
    expect(source).toContain('absolute right-14 top-1/2');
    expect(source).not.toContain('w-9 h-9');
  });

  it('ThemeSwitcher e sign-in-page: w-11 h-11', () => {
    expect(read('ThemeSwitcher.tsx')).toContain('justify-center w-11 h-11 rounded-xl');
    expect(read('ThemeSwitcher.tsx')).not.toContain('w-10 h-10');
    expect(read('sign-in-page.tsx')).toContain('className="w-11 h-11 bg-black/20');
    expect(read('sign-in-page.tsx')).not.toContain('w-10 h-10');
  });
});
