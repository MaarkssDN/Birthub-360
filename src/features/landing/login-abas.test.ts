import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const hook = readFileSync(
  'src/features/landing/pages/landing360/useLanding360Auth.ts',
  'utf8',
);
const login = readFileSync(
  'src/features/landing/pages/landing360/Landing360Login.tsx',
  'utf8',
);

describe('abas do login — teclado (Leo 36, id4070)', () => {
  it('setas trocam a aba e movem o foco para ela (roving tabindex)', () => {
    expect(hook).toContain("e.key === 'ArrowRight' || e.key === 'ArrowLeft'");
    expect(hook).toContain('setAuthMethod(nextTab)');
    expect(hook).toContain('document.getElementById(`auth-tab-${nextTab}`)?.focus()');
  });

  it('Home vai para a primeira aba e End para a última', () => {
    expect(hook).toContain("e.key === 'Home'");
    expect(hook).toContain('nextTab = tabs[0]');
    expect(hook).toContain("e.key === 'End'");
    expect(hook).toContain('nextTab = tabs[tabs.length - 1]');
  });

  it('ids das abas conferem com o alvo do foco', () => {
    expect(login).toContain('id="auth-tab-email"');
    expect(login).toContain('id="auth-tab-sso"');
    expect(login).toContain("tabIndex={authMethod === 'email' ? 0 : -1}");
    expect(login).toContain("tabIndex={authMethod === 'sso' ? 0 : -1}");
  });
});
