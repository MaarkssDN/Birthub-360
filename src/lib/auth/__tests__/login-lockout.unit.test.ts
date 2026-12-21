/**
 * FIX-AUTH-3-20261215 (Nera 96) — incremento atômico do lockout por conta.
 * O store fake simula o banco: increment é atômico e lockIfNotLocked só grava
 * se não houver bloqueio vigente.
 */
import { describe, expect, it } from 'vitest';

import { recordFailedLoginAttempt, type LoginLockoutStore } from '../login-lockout.js';

function fakeStore(initialAttempts = 0) {
  const state = { attempts: initialAttempts, lockedUntil: null as Date | null };
  const store: LoginLockoutStore = {
    incrementFailedAttempts: async () => ({ failedLoginAttempts: ++state.attempts }),
    lockIfNotLocked: async (_userId, lockedUntil, now) => {
      if (state.lockedUntil && state.lockedUntil > now) return 0;
      state.lockedUntil = lockedUntil;
      return 1;
    },
  };
  return { state, store };
}

describe('recordFailedLoginAttempt', () => {
  it('abaixo do limite não bloqueia', async () => {
    const { state, store } = fakeStore(2);
    const result = await recordFailedLoginAttempt(store, 'u1', 5, 15 * 60 * 1000);
    expect(result).toEqual({ attempts: 3, locked: false });
    expect(state.lockedUntil).toBeNull();
  });

  it('na tentativa que atinge o limite, bloqueia pela duração configurada', async () => {
    const { state, store } = fakeStore(4);
    const now = new Date('2026-12-15T21:30:00-03:00');
    const result = await recordFailedLoginAttempt(store, 'u1', 5, 15 * 60 * 1000, now);
    expect(result).toEqual({ attempts: 5, locked: true });
    expect(state.lockedUntil?.getTime()).toBe(now.getTime() + 15 * 60 * 1000);
  });

  it('tentativas paralelas contam todas e não empurram o bloqueio vigente', async () => {
    const { state, store } = fakeStore(0);
    const now = new Date('2026-12-15T21:30:00-03:00');
    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        recordFailedLoginAttempt(store, 'u1', 5, 15 * 60 * 1000, now),
      ),
    );
    expect(state.attempts).toBe(10);
    expect(results.filter((r) => r.locked)).toHaveLength(1);
    expect(state.lockedUntil?.getTime()).toBe(now.getTime() + 15 * 60 * 1000);
  });

  it('após o bloqueio expirar, nova falha volta a bloquear', async () => {
    const { state, store } = fakeStore(5);
    state.lockedUntil = new Date('2026-12-15T21:00:00-03:00');
    const now = new Date('2026-12-15T21:30:00-03:00');
    const result = await recordFailedLoginAttempt(store, 'u1', 5, 15 * 60 * 1000, now);
    expect(result.locked).toBe(true);
    expect(state.lockedUntil?.getTime()).toBe(now.getTime() + 15 * 60 * 1000);
  });
});
