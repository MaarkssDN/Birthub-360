import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

describe('aria-current na navegação ativa do shell', () => {
  it('switcher do ExecutiveHeader marca o hub ativo com aria-current=page', () => {
    const src = read('src/components/layout/ExecutiveHeader.tsx');
    expect(src).toContain("aria-current={isActive ? 'page' : undefined}");
  });

  it('navegações principais do shell já expõem aria-current (regressão)', () => {
    expect(read('src/components/layout/ModuleRail.tsx')).toContain('aria-current=');
    expect(read('src/components/layout/ModuleNavPanel.tsx')).toContain('aria-current=');
    expect(read('src/components/layout/AppBreadcrumbs.tsx')).toContain('aria-current="page"');
  });
});
