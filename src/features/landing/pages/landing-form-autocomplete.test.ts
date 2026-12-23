import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8');

describe('landing form autocomplete/name (Léo 36)', () => {
  it('associa o label do domínio SSO no Impeccable', () => {
    const src = read('src/features/landing/pages/Landing360Impeccable.tsx');
    expect(src).toContain('<label htmlFor="sso-domain-impeccable">Domínio corporativo</label>');
    expect(src).toContain('id="sso-domain-impeccable"');
    expect(src).toContain('name="sso-domain"');
  });

  it('declara name e autoComplete nos 9 inputs aplicáveis', () => {
    const act6 = read('src/features/landing/luxury/components/Act6PrivatePortal.tsx');
    const publicPage = read('src/features/landing/pages/landing360/Landing360PublicPage.tsx');
    const login = read('src/features/landing/pages/landing360/Landing360Login.tsx');
    const impeccable = read('src/features/landing/pages/Landing360Impeccable.tsx');

    for (const token of [
      'name="nome"',
      'autoComplete="name"',
      'name="email"',
      'autoComplete="email"',
      'name="whatsapp"',
      'autoComplete="tel"',
      'name="empresa"',
      'autoComplete="organization"',
    ]) {
      expect(act6).toContain(token);
    }
    for (const token of [
      'name="nome"',
      'autoComplete="name"',
      'name="email"',
      'autoComplete="email"',
      'name="whatsapp"',
      'autoComplete="tel"',
    ]) {
      expect(publicPage).toContain(token);
    }
    expect(login).toContain('name="sso-domain"');
    expect(login).toContain('autoComplete="off"');
    expect(impeccable).toContain('autoComplete="off"');
  });
});
