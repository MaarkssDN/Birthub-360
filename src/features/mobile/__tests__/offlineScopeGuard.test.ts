import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

class FakeBroadcastChannel {
  static instances: FakeBroadcastChannel[] = [];
  onmessage: ((event: { data: unknown }) => void) | null = null;
  constructor(public name: string) {
    FakeBroadcastChannel.instances.push(this);
  }
  postMessage(message: unknown) {
    for (const other of FakeBroadcastChannel.instances) {
      if (other !== this) other.onmessage?.({ data: message });
    }
  }
  close() {}
}

describe('offlineScopeGuard (ID223)', () => {
  beforeEach(() => {
    vi.resetModules();
    FakeBroadcastChannel.instances = [];
    vi.stubGlobal('BroadcastChannel', FakeBroadcastChannel);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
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

  it('logout em outra aba invalida esta guarda via BroadcastChannel (multi-aba)', async () => {
    const { offlineScopeGuard } = await import('../offlineScopeGuard.js');
    const token = offlineScopeGuard.invalidate();
    expect(offlineScopeGuard.release(token, 'user-a')).toBe(true);
    expect(offlineScopeGuard.isInvalidated()).toBe(false);
    expect(offlineScopeGuard.currentOwner()).toBe('user-a');

    // Outra aba do mesmo navegador faz logout e avisa no canal.
    const otherTab = new FakeBroadcastChannel('birthhub-offline-scope');
    otherTab.postMessage({ type: 'invalidate' });

    expect(offlineScopeGuard.isInvalidated()).toBe(true);
    expect(offlineScopeGuard.currentOwner()).toBeNull();
    // Token antigo não reabre depois do aviso.
    expect(offlineScopeGuard.release(token, 'user-a')).toBe(false);
  });

  it('mensagem estranha no canal não invalida', async () => {
    const { offlineScopeGuard } = await import('../offlineScopeGuard.js');
    const token = offlineScopeGuard.invalidate();
    expect(offlineScopeGuard.release(token, 'user-a')).toBe(true);
    const otherTab = new FakeBroadcastChannel('birthhub-offline-scope');
    otherTab.postMessage({ type: 'outro' });
    expect(offlineScopeGuard.isInvalidated()).toBe(false);
  });
});
