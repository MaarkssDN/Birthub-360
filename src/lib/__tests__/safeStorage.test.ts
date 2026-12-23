import { afterEach, describe, expect, it, vi } from 'vitest';
import { safeStorageGet, safeStorageSet } from '../safeStorage.js';

describe('safeStorage (varredura H30)', () => {
  afterEach(() => vi.restoreAllMocks());

  it('getItem lançando retorna null sem exceção', () => {
    vi.spyOn(window.localStorage, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(safeStorageGet('k')).toBeNull();
  });

  it('setItem lançando é no-op sem exceção', () => {
    vi.spyOn(window.localStorage, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(() => safeStorageSet('k', 'v')).not.toThrow();
  });

  it('caminho normal lê e escreve', () => {
    safeStorageSet('h30-test', 'ok');
    expect(safeStorageGet('h30-test')).toBe('ok');
    window.localStorage.removeItem('h30-test');
  });
});
