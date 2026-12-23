import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

describe('skip link rotas públicas landing (Léo 36)', () => {
  it('Landing360 (/, /welcome) renderiza SkipLink antes da topbar na vista pública', () => {
    const src = read('src/features/landing/pages/Landing360.tsx');
    expect(src).toContain("from '@/components/a11y/index.js'");
    expect(src.indexOf('<SkipLink')).toBeGreaterThan(-1);
    expect(src.indexOf('<SkipLink')).toBeLessThan(src.indexOf('<Landing360Topbar'));
  });

  it('alvo main-content focável existe após a topbar (PublicPage) e na V2', () => {
    const pub = read('src/features/landing/pages/landing360/Landing360PublicPage.tsx');
    expect(pub).toContain('id="main-content" tabIndex={-1}');
    const v2 = read('src/features/landing/v2/Landing360V2.tsx');
    expect(v2).toContain('<SkipLink />');
    expect(v2.indexOf('<SkipLink')).toBeLessThan(v2.indexOf('<header'));
    expect(v2).toContain('<section id="main-content" tabIndex={-1}');
  });
});
