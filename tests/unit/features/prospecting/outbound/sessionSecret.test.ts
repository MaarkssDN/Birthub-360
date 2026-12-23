/**
 * AUDIT-AUTH-20261215 (Nera 96) — SESSION_SECRET fail-closed em produção.
 *
 * Antes, sem SESSION_SECRET válido o outbound assinava sessões com um segredo
 * fixo conhecido de quem tem o código-fonte, inclusive em produção (só um
 * console.warn). Agora: produção sem segredo válido não emite nem aceita
 * sessão; fora de produção o fallback de desenvolvimento continua existindo.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  createSessionToken,
  verifySessionToken,
} from '@/features/prospecting/outbound/server/auth';

const USER = { id: 'u1', role: 'admin', company: 'empresa-a' };
const VALID_SECRET = 'segredo-de-teste-com-mais-de-16-chars';

describe('SESSION_SECRET do outbound (fail-closed em produção)', () => {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalSecret = process.env.SESSION_SECRET;

  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalNodeEnv;
    if (originalSecret === undefined) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = originalSecret;
  });

  it('produção sem SESSION_SECRET: não emite sessão', () => {
    process.env.NODE_ENV = 'production';
    delete process.env.SESSION_SECRET;
    expect(() => createSessionToken(USER)).toThrow(/SESSION_SECRET/);
  });

  it('produção com SESSION_SECRET curto demais: não emite sessão', () => {
    process.env.NODE_ENV = 'production';
    process.env.SESSION_SECRET = 'curto';
    expect(() => createSessionToken(USER)).toThrow(/SESSION_SECRET/);
  });

  it('produção sem SESSION_SECRET: rejeita token forjado com o segredo de desenvolvimento', () => {
    process.env.NODE_ENV = 'development';
    delete process.env.SESSION_SECRET;
    const forged = createSessionToken(USER);

    process.env.NODE_ENV = 'production';
    expect(verifySessionToken(forged)).toBeNull();
  });

  it('produção com SESSION_SECRET válido: emite e verifica normalmente', () => {
    process.env.NODE_ENV = 'production';
    process.env.SESSION_SECRET = VALID_SECRET;
    const token = createSessionToken(USER);
    expect(verifySessionToken(token)).toEqual(USER);
  });

  it('fora de produção sem SESSION_SECRET: fallback de desenvolvimento continua funcionando', () => {
    process.env.NODE_ENV = 'development';
    delete process.env.SESSION_SECRET;
    const token = createSessionToken(USER);
    expect(verifySessionToken(token)).toEqual(USER);
  });
});
