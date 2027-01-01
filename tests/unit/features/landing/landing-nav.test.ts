import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

function tsxFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return tsxFiles(path);
    return name.endsWith('.tsx') ? [path] : [];
  });
}

describe('landing nav aria-label', () => {
  const files = tsxFiles(join(process.cwd(), 'src/features/landing'));
  const navs = files.flatMap((file) => {
    const source = readFileSync(file, 'utf8');
    return [...source.matchAll(/<nav\b[^>]*>/g)].map((m) => ({ file, tag: m[0] }));
  });

  it('toda nav da landing tem nome acessível', () => {
    expect(navs.length).toBeGreaterThan(0);
    for (const { file, tag } of navs) {
      expect(tag, file).toMatch(/aria-label(ledby)?=/);
    }
  });

  it('Luxury e Impeccable usam Navegação principal', () => {
    for (const name of ['LuxuryHeaderHUD.tsx', 'Landing360Impeccable.tsx']) {
      const nav = navs.find(({ file }) => file.endsWith(name));
      expect(nav?.tag).toContain('aria-label="Navegação principal"');
    }
  });
});
