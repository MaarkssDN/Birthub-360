import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolveSecureCookies } from '../secureCookies.js';

// Testes do Agente 96 (Nera) — POS3-96-SESSIONS-COOKIES. Cobrem a correção do
// handoff 96→00 (Onda 3): cookie `Secure` fail-closed em produção. Antes, produção
// com BETTER_AUTH_URL=http://dominio-publico emitia cookies de sessão sem Secure.

describe('resolveSecureCookies — flag Secure do cookie de sessão', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('produção sem SECURE_COOKIES e BETTER_AUTH_URL http → Secure LIGADO (fail-closed)', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('SECURE_COOKIES', '');
    vi.stubEnv('BETTER_AUTH_URL', 'http://app.birthhub360.com.br');
    // stubEnv com '' deixa a var definida e vazia — o que importa é !== 'false'.
    expect(resolveSecureCookies()).toBe(true);
  });

  it('produção sem SECURE_COOKIES e sem BETTER_AUTH_URL → Secure LIGADO', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('BETTER_AUTH_URL', '');
    expect(resolveSecureCookies()).toBe(true);
  });

  it('produção com SECURE_COOKIES=false explícito → Secure DESLIGADO (opt-out documentado)', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('SECURE_COOKIES', 'false');
    expect(resolveSecureCookies()).toBe(false);
  });

  it('produção com SECURE_COOKIES=true → Secure LIGADO', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('SECURE_COOKIES', 'true');
    vi.stubEnv('BETTER_AUTH_URL', 'http://intranet.local');
    expect(resolveSecureCookies()).toBe(true);
  });

  it('dev com BETTER_AUTH_URL https → Secure LIGADO', () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('SECURE_COOKIES', '');
    vi.stubEnv('BETTER_AUTH_URL', 'https://birthhub360-dev-server.loca.lt');
    expect(resolveSecureCookies()).toBe(true);
  });

  it('dev em http://localhost sem overrides → Secure DESLIGADO (não quebra dev local)', () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('SECURE_COOKIES', '');
    vi.stubEnv('BETTER_AUTH_URL', 'http://localhost:3005');
    expect(resolveSecureCookies()).toBe(false);
  });

  it('dev com SECURE_COOKIES=true → Secure LIGADO (ex.: túnel https de teste)', () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('SECURE_COOKIES', 'true');
    vi.stubEnv('BETTER_AUTH_URL', 'http://localhost:3005');
    expect(resolveSecureCookies()).toBe(true);
  });
});
