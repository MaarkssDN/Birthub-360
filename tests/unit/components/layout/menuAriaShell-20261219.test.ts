import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

describe('menu/dropdown aria-expanded no shell', () => {
  it('botão do menu mobile anuncia estado e controla o drawer', () => {
    const src = read('src/components/layout/AppTopbar.tsx');
    const start = src.indexOf('topbar-open-mobile-nav');
    const block = src.slice(Math.max(0, start - 700), start);
    expect(block).toContain('aria-expanded={mobileNavOpen}');
    expect(block).toContain('aria-controls="mobile-nav-drawer"');
    expect(block).toContain("'Fechar menu de navegação' : 'Abrir menu de navegação'");
    expect(read('src/components/layout/MobileNavDrawer.tsx')).toContain(
      'id="mobile-nav-drawer"',
    );
    expect(read('src/components/layout/MainLayout.tsx')).toContain(
      'mobileNavOpen={mobileNavOpen}',
    );
  });

  it('toggles do shell já corretos mantêm aria-expanded (regressão)', () => {
    expect(read('src/components/layout/ModuleRail.tsx')).toContain(
      'aria-expanded={!panelCollapsed}',
    );
    expect(read('src/components/layout/AssistantsDock.tsx')).toContain('aria-expanded={open}');
    const dropdown = read('src/components/ui/DropdownMenu.tsx');
    expect(dropdown).toContain('aria-haspopup="true"');
    expect(dropdown).toContain('aria-expanded={isOpen}');
  });
});
