import { beforeEach, describe, expect, it, vi } from 'vitest';

describe('offlineScopeGuard (ID223)', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it('invalida sincronamente com token monotônico e fecha o escopo', async () => {
    const { offlineScopeGuard } = await import('../offlineScopeGuard.js');
    // Nasce fechada (fail-closed) até o AuthContext liberar com sessão autenticada.
    expect(offlineScopeGuard.isInvalidated()).toBe(true);
    const first = offlineScopeGuard.invalidate();
    expect(offlineScopeGuard.isInvalidated()).toBe(true);
    expect(offlineScopeGuard.currentToken()).toBe(first);
    const second = offlineScopeGuard.invalidate();
    expect(second).toBeGreaterThan(first);
    expect(offlineScopeGuard.currentToken()).toBe(second);
  });

  it('release com token velho não reabre; com token vigente reabre', async () => {
    const { offlineScopeGuard } = await import('../offlineScopeGuard.js');
    const stale = offlineScopeGuard.invalidate();
    const current = offlineScopeGuard.invalidate();
    expect(offlineScopeGuard.release(stale)).toBe(false);
    expect(offlineScopeGuard.isInvalidated()).toBe(true);
    expect(offlineScopeGuard.release(current)).toBe(true);
    expect(offlineScopeGuard.isInvalidated()).toBe(false);
  });
});
