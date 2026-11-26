import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  DESIGN_V2_FLAGS,
  disableAllDesignV2,
  enableAllDesignV2,
  isDesignV2Enabled,
  setDesignV2Flag,
  toggleDesignV2Flag,
} from '../../../src/config/feature-flags';

describe('DESIGN_V2_FLAGS — governança estritamente opt-in', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('retorna false por padrão para todas as flags quando localStorage está vazio (inclusive em DEV/TEST)', () => {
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
});
