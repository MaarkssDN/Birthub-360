import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Varredura H30 (Leo 36, 18/12/2026): campos obrigatorios da landing devem
// declarar required/aria-required; opcionais nao devem declarar.
const read = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8');

function inputBlock(source: string, id: string): string {
  const idx = source.indexOf(`id="${id}"`);
  expect(idx, `input #${id} nao encontrado`).toBeGreaterThan(-1);
  const start = source.lastIndexOf('<input', idx);
  const end = source.indexOf('/>', idx);
  return source.slice(start, end);
}

describe('landing: required/aria-required nos campos obrigatorios', () => {
  const login = read('src/features/landing/pages/landing360/Landing360Login.tsx');
  const lead = read('src/features/landing/pages/landing360/Landing360PublicPage.tsx');
  const portal = read('src/features/landing/luxury/components/Act6PrivatePortal.tsx');

  it('dominio SSO (fora de form, exigido pelo handler) declara aria-required', () => {
    expect(inputBlock(login, 'sso-domain')).toContain('aria-required="true"');
  });

  it('login e-mail/senha/nome obrigatorios (nome required pelo patch signup, posterior)', () => {
    expect(inputBlock(login, 'login-email')).toMatch(/\brequired\b/);
    expect(inputBlock(login, 'login-password')).toMatch(/\brequired\b/);
    expect(inputBlock(login, 'login-name')).toMatch(/\brequired\b/);
  });

  it('lead nome/e-mail/consentimento obrigatorios, WhatsApp opcional', () => {
    expect(inputBlock(lead, 'lead-nome')).toMatch(/\brequired\b/);
    expect(inputBlock(lead, 'lead-email')).toMatch(/\brequired\b/);
    expect(inputBlock(lead, 'lead-whatsapp')).not.toMatch(/\brequired\b/);
  });

  it('portal nome/e-mail/whatsapp/consentimento obrigatorios, empresa opcional', () => {
    for (const id of ['portal-name', 'portal-email', 'portal-whatsapp', 'portal-consent']) {
      expect(inputBlock(portal, id), id).toMatch(/\brequired\b/);
    }
    expect(inputBlock(portal, 'portal-company')).not.toMatch(/\brequired\b/);
  });
});
