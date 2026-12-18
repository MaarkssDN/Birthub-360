/**
 * AUDIT-AUTH-20261215 (Nera 96) + política MEFESTO (Marcelo, 2026-12-18) —
 * SESSION_SECRET fail-closed fora de development/test, mínimo de 32 chars.
 *
 * Antes, sem SESSION_SECRET válido o outbound assinava sessões com um segredo
 * fixo conhecido de quem tem o código-fonte, inclusive em produção (só um
 * console.warn). Agora: fora de development/test, sem segredo válido (>= 32)
 * não emite nem aceita sessão; em development/test o fallback continua.
 * Nenhum valor de segredo literal neste arquivo (construído em runtime).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  createSessionToken,
  verifySessionToken,
} from '@/features/prospecting/outbound/server/auth';

const USER = { id: 'u1', role: 'admin', company: 'empresa-a' };
// Construído em runtime para não virar fixture literal detectável por scanner.
const buildSecret = (length: number): string =>
  Array.from({ length }, (_, i) => String.fromCharCode(97 + (i % 26))).join('');

describe('SESSION_SECRET do outbound (fail-closed fora de development/test)', () => {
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

  it('fronteira do mínimo: 31 caracteres recusa, 32 aceita (produção)', () => {
    process.env.NODE_ENV = 'production';
    process.env.SESSION_SECRET = buildSecret(31);
    expect(() => createSessionToken(USER)).toThrow(/SESSION_SECRET/);

    process.env.SESSION_SECRET = buildSecret(32);
    const token = createSessionToken(USER);
    expect(verifySessionToken(token)).toEqual(USER);
  });

  it('segredo só de espaços (ou curto após trim) recusa em produção', () => {
    process.env.NODE_ENV = 'production';
    process.env.SESSION_SECRET = ' '.repeat(40);
    expect(() => createSessionToken(USER)).toThrow(/SESSION_SECRET/);

    process.env.SESSION_SECRET = `  ${buildSecret(20)}  `;
    expect(() => createSessionToken(USER)).toThrow(/SESSION_SECRET/);
  });

  it.each(['staging', 'homologacao', 'Production', ''])(
    'NODE_ENV=%j (fora de development/test) sem segredo: fail-closed',
    (nodeEnv) => {
      process.env.NODE_ENV = nodeEnv;
      delete process.env.SESSION_SECRET;
      expect(() => createSessionToken(USER)).toThrow(/SESSION_SECRET/);
    },
  );

  it('NODE_ENV ausente sem segredo: fail-closed', () => {
    delete process.env.NODE_ENV;
    delete process.env.SESSION_SECRET;
    expect(() => createSessionToken(USER)).toThrow(/SESSION_SECRET/);
  });

  it('produção sem SESSION_SECRET: rejeita token forjado com o segredo de desenvolvimento', () => {
    process.env.NODE_ENV = 'development';
    delete process.env.SESSION_SECRET;
    const forged = createSessionToken(USER);

    process.env.NODE_ENV = 'production';
    expect(verifySessionToken(forged)).toBeNull();
  });

  it('verify com segredo curto em produção: retorna null mesmo para token válido', () => {
    process.env.NODE_ENV = 'production';
    process.env.SESSION_SECRET = buildSecret(32);
    const token = createSessionToken(USER);

    process.env.SESSION_SECRET = buildSecret(16);
    expect(verifySessionToken(token)).toBeNull();
  });

  it('troca de segredo invalida token emitido com o segredo anterior', () => {
    process.env.NODE_ENV = 'production';
    process.env.SESSION_SECRET = buildSecret(32);
    const token = createSessionToken(USER);
    expect(verifySessionToken(token)).toEqual(USER);

    process.env.SESSION_SECRET = buildSecret(33);
    expect(verifySessionToken(token)).toBeNull();
  });

  it.each(['development', 'test'])(
    'NODE_ENV=%s sem SESSION_SECRET: fallback de desenvolvimento funciona',
    (nodeEnv) => {
      process.env.NODE_ENV = nodeEnv;
      delete process.env.SESSION_SECRET;
      const token = createSessionToken(USER);
      expect(verifySessionToken(token)).toEqual(USER);
    },
  );
});
