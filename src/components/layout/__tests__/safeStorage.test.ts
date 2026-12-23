import { afterEach, describe, expect, it, vi } from 'vitest';
import { readShellStorage, writeShellStorage } from '../safeStorage.js';

afterEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
  window.sessionStorage.clear();
});

describe('safeStorage — estado do shell nunca derruba a navegação', () => {
  it('lê e escreve normalmente em local/session', () => {
    writeShellStorage('local', '@birthhub:module-panel-collapsed', 'true');
    writeShellStorage('session', '@birthhub:scroll:/app/crm', '240');
    expect(readShellStorage('local', '@birthhub:module-panel-collapsed')).toBe('true');
    expect(readShellStorage('session', '@birthhub:scroll:/app/crm')).toBe('240');
    expect(readShellStorage('local', 'inexistente')).toBeNull();
  });

  it('getItem lançando (storage bloqueado) vira null, sem exceção', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    expect(() => readShellStorage('local', 'k')).not.toThrow();
    expect(readShellStorage('local', 'k')).toBeNull();
    expect(readShellStorage('session', 'k')).toBeNull();
  });

  it('setItem lançando (quota/privado) é engolido, sem exceção', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('quota', 'QuotaExceededError');
    });
    expect(() => writeShellStorage('local', 'k', 'v')).not.toThrow();
    expect(() => writeShellStorage('session', 'k', 'v')).not.toThrow();
  });

  it('acesso ao próprio window.localStorage lançando vira null/no-op', () => {
    const descriptor = Object.getOwnPropertyDescriptor(window, 'localStorage');
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() {
        throw new DOMException('blocked', 'SecurityError');
      },
    });
    try {
      expect(readShellStorage('local', 'k')).toBeNull();
      expect(() => writeShellStorage('local', 'k', 'v')).not.toThrow();
    } finally {
      if (descriptor) Object.defineProperty(window, 'localStorage', descriptor);
    }
  });
});
