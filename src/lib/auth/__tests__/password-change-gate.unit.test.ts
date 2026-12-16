/**
 * FIX-AUTH-2-20261215 (Nera 96) — gate server-side da troca de senha obrigatória.
 * Só `true` explícito bloqueia; ausência/null/false liberam (sessões legadas e mocks
 * sem o campo não podem ser derrubados).
 */
import { describe, expect, it } from 'vitest';

import { isPasswordChangeRequired, MUST_CHANGE_PASSWORD_ERROR } from '../password-change-gate.js';

describe('isPasswordChangeRequired', () => {
  it('bloqueia somente com mustChangePassword === true', () => {
    expect(isPasswordChangeRequired({ mustChangePassword: true })).toBe(true);
  });

  it('libera false, null, ausência de campo e usuário nulo/indefinido', () => {
    expect(isPasswordChangeRequired({ mustChangePassword: false })).toBe(false);
    expect(isPasswordChangeRequired({ mustChangePassword: null })).toBe(false);
    expect(isPasswordChangeRequired({})).toBe(false);
    expect(isPasswordChangeRequired(null)).toBe(false);
    expect(isPasswordChangeRequired(undefined)).toBe(false);
  });

  it('erro do gate carrega código estável para o cliente', () => {
    expect(MUST_CHANGE_PASSWORD_ERROR).toMatchObject({
      success: false,
      code: 'MUST_CHANGE_PASSWORD',
    });
  });
});
