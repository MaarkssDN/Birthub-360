/**
 * FIX-AUTH-11-20261216 (Nera 96) — política de auth explícita e consistente
 * com o que o produto promete (e-mail de reset: "válido por 1 hora";
 * front de troca de senha: mínimo de 8 caracteres).
 */
import { describe, expect, it } from 'vitest';

import {
  CHANGE_EMAIL_ENABLED,
  DELETE_USER_ENABLED,
  EMAIL_VERIFICATION_TOKEN_TTL_SECONDS,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  RATE_LIMIT_CREDENTIAL_MAX,
  RATE_LIMIT_CREDENTIAL_WINDOW_SECONDS,
  RATE_LIMIT_EMAIL_MAX,
  RATE_LIMIT_EMAIL_WINDOW_SECONDS,
  RATE_LIMIT_MAX,
  RATE_LIMIT_STORAGE,
  RATE_LIMIT_WINDOW_SECONDS,
  RESET_PASSWORD_TOKEN_TTL_SECONDS,
  SESSION_EXPIRES_IN_SECONDS,
  SESSION_FRESH_AGE_SECONDS,
  SESSION_UPDATE_AGE_SECONDS,
} from '../auth-policy.js';

describe('auth-policy', () => {
  it('senha entre 8 e 128 caracteres', () => {
    expect(PASSWORD_MIN_LENGTH).toBe(8);
    expect(PASSWORD_MAX_LENGTH).toBe(128);
    expect(PASSWORD_MAX_LENGTH).toBeGreaterThan(PASSWORD_MIN_LENGTH);
  });

  it('token de reset vale 1 hora, como promete o e-mail', () => {
    expect(RESET_PASSWORD_TOKEN_TTL_SECONDS).toBe(3600);
  });

  it('troca de e-mail e exclusão self-service fechadas', () => {
    expect(CHANGE_EMAIL_ENABLED).toBe(false);
    expect(DELETE_USER_ENABLED).toBe(false);
  });

  // FIX-AUTH-14: valores iguais aos defaults do better-auth 1.7.14
  // conferidos na lib instalada — mudar aqui é decisão revisável, não
  // efeito colateral de upgrade.
  it('rate limit base da lib: 100 por 10s, storage em memória', () => {
    expect(RATE_LIMIT_WINDOW_SECONDS).toBe(10);
    expect(RATE_LIMIT_MAX).toBe(100);
    expect(RATE_LIMIT_STORAGE).toBe('memory');
  });

  it('rajada de credencial mais apertada que a base: 3 por 10s', () => {
    expect(RATE_LIMIT_CREDENTIAL_WINDOW_SECONDS).toBe(10);
    expect(RATE_LIMIT_CREDENTIAL_MAX).toBe(3);
    expect(RATE_LIMIT_CREDENTIAL_MAX).toBeLessThan(RATE_LIMIT_MAX);
  });

  it('rajada de e-mail: 3 por 60s', () => {
    expect(RATE_LIMIT_EMAIL_WINDOW_SECONDS).toBe(60);
    expect(RATE_LIMIT_EMAIL_MAX).toBe(3);
  });

  // FIX-AUTH-15: valores iguais aos vigentes no better-auth 1.7.14
  // (sessionConfig e token de verificação conferidos na lib instalada).
  it('sessão de 7 dias, renovação e frescor de 24h', () => {
    expect(SESSION_EXPIRES_IN_SECONDS).toBe(604800);
    expect(SESSION_UPDATE_AGE_SECONDS).toBe(86400);
    expect(SESSION_FRESH_AGE_SECONDS).toBe(86400);
    expect(SESSION_FRESH_AGE_SECONDS).toBeLessThan(SESSION_EXPIRES_IN_SECONDS);
  });

  it('link de verificação de e-mail vale 1 hora', () => {
    expect(EMAIL_VERIFICATION_TOKEN_TTL_SECONDS).toBe(3600);
  });
});
