import { describe, expect, it } from 'vitest';
import { isTabVisibleInNav } from '../moduleRegistry.js';

// Lote shell visibilidade por papel (Noa 31, decisão Astra 2026-12-13):
// settings é admin e a Command Palette usa a mesma régua do registry.
describe('nav — visibilidade por papel', () => {
  const semPapel = {};
  const gestor = { canManageOperations: true };
  const admin = { canManageOperations: true, isAdmin: true };

  it('Ajustes Globais (settings) só para admin', () => {
    expect(isTabVisibleInNav('settings', semPapel)).toBe(false);
    expect(isTabVisibleInNav('settings', gestor)).toBe(false);
    expect(isTabVisibleInNav('settings', admin)).toBe(true);
  });

  it('itens operations só para ADMIN/GESTOR', () => {
    expect(isTabVisibleInNav('integrations', semPapel)).toBe(false);
    expect(isTabVisibleInNav('automations', gestor)).toBe(true);
  });

  it('itens admin do M09 seguem gated', () => {
    expect(isTabVisibleInNav('team', gestor)).toBe(false);
    expect(isTabVisibleInNav('usage', admin)).toBe(true);
  });

  it('uso comercial diário segue aberto e tab sem item não é escondida', () => {
    expect(isTabVisibleInNav('contacts', semPapel)).toBe(true);
    expect(isTabVisibleInNav('settings_hub', semPapel)).toBe(false);
    expect(isTabVisibleInNav('settings_hub', admin)).toBe(true);
  });
});
