import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DESIGN_V2_FLAGS,
  disableAllDesignV2,
  enableAllDesignV2,
  isDesignV2Enabled,
  setDesignV2Flag,
  toggleDesignV2Flag,
} from '../../../src/config/feature-flags';

describe('DESIGN_V2_FLAGS — governança estritamente opt-in (DEV, TEST, PROD, SSR e Storage bloqueado)', () => {
  beforeEach(() => {
    if (typeof localStorage !== 'undefined' && localStorage && typeof localStorage.clear === 'function') {
      localStorage.clear();
    }
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (typeof localStorage !== 'undefined' && localStorage && typeof localStorage.clear === 'function') {
      localStorage.clear();
    }
  });

  it('retorna false por padrão para todas as 10 flags quando localStorage está vazio (inclusive em DEV/TEST)', () => {
    for (const flag of Object.values(DESIGN_V2_FLAGS)) {
      expect(isDesignV2Enabled(flag)).toBe(false);
    }
  });

  it('ativa e desativa uma flag individualmente via setDesignV2Flag e toggleDesignV2Flag', () => {
    expect(isDesignV2Enabled(DESIGN_V2_FLAGS.NEW_LANDING)).toBe(false);

    setDesignV2Flag(DESIGN_V2_FLAGS.NEW_LANDING, true);
    expect(isDesignV2Enabled(DESIGN_V2_FLAGS.NEW_LANDING)).toBe(true);
    expect(isDesignV2Enabled(DESIGN_V2_FLAGS.NEW_NAVIGATION)).toBe(false);

    toggleDesignV2Flag(DESIGN_V2_FLAGS.NEW_LANDING);
    expect(isDesignV2Enabled(DESIGN_V2_FLAGS.NEW_LANDING)).toBe(false);
  });

  it('enableAllDesignV2 e disableAllDesignV2 controlam todas as flags em bloco', () => {
    enableAllDesignV2();
    for (const flag of Object.values(DESIGN_V2_FLAGS)) {
      expect(isDesignV2Enabled(flag)).toBe(true);
    }

    disableAllDesignV2();
    for (const flag of Object.values(DESIGN_V2_FLAGS)) {
      expect(isDesignV2Enabled(flag)).toBe(false);
    }
  });

  it('retorna false com segurança em SSR (window ou localStorage indefinidos) sem lançar erro', () => {
    const originalWindow = globalThis.window;
    try {
      // Simula ambiente SSR onde window não está definido
      vi.stubGlobal('window', undefined);
      expect(isDesignV2Enabled(DESIGN_V2_FLAGS.NEW_LANDING)).toBe(false);
      expect(() => setDesignV2Flag(DESIGN_V2_FLAGS.NEW_LANDING, true)).not.toThrow();
      expect(() => enableAllDesignV2()).not.toThrow();
      expect(() => disableAllDesignV2()).not.toThrow();
    } finally {
      vi.stubGlobal('window', originalWindow);
    }
  });

  it('retorna false (fail-closed) quando o navegador bloqueia Web Storage (SecurityError / modo privado restrito)', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('The operation is insecure.', 'SecurityError');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('QuotaExceededError or SecurityError', 'SecurityError');
    });

    for (const flag of Object.values(DESIGN_V2_FLAGS)) {
      expect(isDesignV2Enabled(flag)).toBe(false);
    }
    expect(() => setDesignV2Flag(DESIGN_V2_FLAGS.NEW_LANDING, true)).not.toThrow();
    expect(() => toggleDesignV2Flag(DESIGN_V2_FLAGS.NEW_LANDING)).not.toThrow();
  });
});
