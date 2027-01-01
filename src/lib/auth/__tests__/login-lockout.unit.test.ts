/**
 * FIX-AUTH-12-20261217 (Nera 96) — conta bloqueada anti-enumeração.
 */
import { describe, expect, it } from 'vitest';

import {
  INVALID_LOGIN_ERROR_CODE,
  INVALID_LOGIN_ERROR_MESSAGE,
  INVALID_LOGIN_ERROR_STATUS,
  invalidLoginErrorBody,
  isAccountLocked,
  shouldCountFailedLoginAttempt,
} from '../login-lockout.js';

describe('resposta de login inválido (conta bloqueada = credencial inválida)', () => {
  it('é idêntica à do Better Auth para senha errada/conta inexistente', () => {
    // sign-in/email do better-auth: APIError.from("UNAUTHORIZED",
    // BASE_ERROR_CODES.INVALID_EMAIL_OR_PASSWORD) nos três casos internos
    // (usuário inexistente, sem senha cadastrada, senha errada).
    expect(INVALID_LOGIN_ERROR_STATUS).toBe('UNAUTHORIZED');
    expect(invalidLoginErrorBody()).toEqual({
      message: 'Invalid email or password',
      code: 'INVALID_EMAIL_OR_PASSWORD',
    });
    expect(INVALID_LOGIN_ERROR_MESSAGE).toBe('Invalid email or password');
    expect(INVALID_LOGIN_ERROR_CODE).toBe('INVALID_EMAIL_OR_PASSWORD');
  });

  it('não carrega nenhum marcador de bloqueio/existência', () => {
    const body = invalidLoginErrorBody();
    expect(Object.keys(body).sort()).toEqual(['code', 'message']);
    expect(JSON.stringify(body)).not.toMatch(/lock|bloque/i);
  });
});

describe('isAccountLocked', () => {
  const now = 1_000_000;

  it('bloqueada só enquanto lockedUntil está no futuro', () => {
    expect(isAccountLocked(new Date(now + 1), now)).toBe(true);
    expect(isAccountLocked(new Date(now), now)).toBe(false);
    expect(isAccountLocked(new Date(now - 1), now)).toBe(false);
    expect(isAccountLocked(null, now)).toBe(false);
    expect(isAccountLocked(undefined, now)).toBe(false);
  });

  it('relógio/data inválidos não desligam o bloqueio (FIX-AUTH-57)', () => {
    const locked = new Date(now + 60_000);
    // now inválido com bloqueio registrado: fail-closed, segue bloqueada.
    expect(isAccountLocked(locked, Number.NaN)).toBe(true);
    expect(isAccountLocked(locked, Number.POSITIVE_INFINITY)).toBe(true);
    expect(isAccountLocked(locked, Number.NEGATIVE_INFINITY)).toBe(true);
    // lockedUntil inválido (getTime NaN) também não vira "livre".
    expect(isAccountLocked(new Date(Number.NaN), now)).toBe(true);
    // Sem bloqueio registrado, relógio inválido não inventa bloqueio.
    expect(isAccountLocked(null, Number.NaN)).toBe(false);
    expect(isAccountLocked(undefined, Number.POSITIVE_INFINITY)).toBe(false);
    // E a não-recontagem herda: falha com relógio inválido não reconta
    // nem empurra o bloqueio.
    expect(
      shouldCountFailedLoginAttempt({ failed: true, lockedUntil: locked, now: Number.NaN }),
    ).toBe(false);
  });

  it('lockedUntil fora da forma Date não lança nem aceita getTime forjado (FIX-AUTH-73)', () => {
    // Valor registrado desserializado/malformado (string ISO, epoch, objeto
    // com getTime forjado no passado): lançar quebraria a resposta neutra
    // anti-enumeração com um 500 distinto, e confiar no getTime alheio
    // desligaria o bloqueio. Fail-closed sem lançar, como a FIX-AUTH-57.
    const malformed = [
      new Date(now + 60_000).toISOString(),
      now + 60_000,
      { getTime: () => now - 60_000 },
      true,
      '',
      0,
    ] as unknown as Date[];
    for (const lockedUntil of malformed) {
      expect(isAccountLocked(lockedUntil, now)).toBe(true);
      expect(shouldCountFailedLoginAttempt({ failed: true, lockedUntil, now })).toBe(false);
    }
    // Forma canônica segue exatamente como antes.
    expect(isAccountLocked(new Date(now + 1), now)).toBe(true);
    expect(isAccountLocked(new Date(now - 1), now)).toBe(false);
    expect(isAccountLocked(null, now)).toBe(false);
  });
});

describe('shouldCountFailedLoginAttempt (não-recontagem sem código exposto)', () => {
  const now = 1_000_000;

  it('falha normal conta; falha durante o bloqueio não reconta', () => {
    expect(shouldCountFailedLoginAttempt({ failed: true, lockedUntil: null, now })).toBe(true);
    expect(
      shouldCountFailedLoginAttempt({ failed: true, lockedUntil: new Date(now - 1), now }),
    ).toBe(true);
    expect(
      shouldCountFailedLoginAttempt({ failed: true, lockedUntil: new Date(now + 60_000), now }),
    ).toBe(false);
  });

  it('sucesso nunca conta como falha', () => {
    expect(shouldCountFailedLoginAttempt({ failed: false, lockedUntil: null, now })).toBe(false);
    expect(
      shouldCountFailedLoginAttempt({ failed: false, lockedUntil: new Date(now + 60_000), now }),
    ).toBe(false);
  });

  it('envelope/failed malformados não contam nem lançam (FIX-AUTH-86)', () => {
    // Envelope fora da forma objeto lançava TypeError no hook `after` — 500
    // distinto da resposta neutra — e `failed` truthy não-boolean ('false',
    // [], {}) contava como falha: sucesso/contexto malformado incrementava
    // o contador e podia bloquear a conta do titular. Só `failed === true`
    // em envelope objeto conta; o resto não conta, sem lançar.
    const malformed = [
      null,
      undefined,
      'failed',
      42,
      [],
      { failed: 'false', lockedUntil: null, now },
      { failed: 'true', lockedUntil: null, now },
      { failed: 1, lockedUntil: null, now },
      { failed: [], lockedUntil: null, now },
      { failed: {}, lockedUntil: null, now },
      { lockedUntil: null, now },
    ] as unknown as Parameters<typeof shouldCountFailedLoginAttempt>[0][];
    for (const input of malformed) {
      expect(shouldCountFailedLoginAttempt(input)).toBe(false);
    }
    // Forma canônica segue exatamente como antes.
    expect(shouldCountFailedLoginAttempt({ failed: true, lockedUntil: null, now })).toBe(true);
    expect(
      shouldCountFailedLoginAttempt({ failed: true, lockedUntil: new Date(now + 60_000), now }),
    ).toBe(false);
  });
});
