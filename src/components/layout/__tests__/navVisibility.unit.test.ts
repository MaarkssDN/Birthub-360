import { describe, expect, it } from 'vitest';
import { getRailModules, isTabVisibleInNav } from '../moduleRegistry.js';
import type { TabType } from '../tabMeta.js';

// Lote shell visibilidade por papel (Noa 31, decisão Astra 2026-12-13):
// settings é admin e a Command Palette usa a mesma régua do registry.
// Matriz ampliada na correção M04 do PR #832 (auditoria M03).
describe('nav — visibilidade por papel', () => {
  const semPapel = {};
  const gestor = { canManageOperations: true };
  // Permissões como a palette/rail as montam a partir do AuthContext:
  // ADMIN e GESTOR gerenciam operações e acessam inteligência/copiloto;
  // outro papel (ex.: CLOSER) só o copiloto.
  const admin = {
    canManageOperations: true,
    isAdmin: true,
    canAccessCommercialIntelligence: true,
    canAccessCopilotoIa: true,
  };
  const gestorCompleto = {
    canManageOperations: true,
    canAccessCommercialIntelligence: true,
    canAccessCopilotoIa: true,
  };
  const outro = { canAccessCopilotoIa: true };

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

  it('uso comercial diário segue aberto e settings de pilar herda o gate admin', () => {
    expect(isTabVisibleInNav('contacts', semPapel)).toBe(true);
    expect(isTabVisibleInNav('settings_hub', semPapel)).toBe(false);
    expect(isTabVisibleInNav('settings_hub', gestor)).toBe(false);
    expect(isTabVisibleInNav('settings_hub', admin)).toBe(true);
  });

  it('matriz ADMIN/GESTOR/outro × abas gated', () => {
    const adminOnly: TabType[] = ['settings', 'settings_hub', 'team', 'usage', 'module-access'];
    for (const tab of adminOnly) {
      expect(isTabVisibleInNav(tab, admin), tab).toBe(true);
      expect(isTabVisibleInNav(tab, gestorCompleto), tab).toBe(false);
      expect(isTabVisibleInNav(tab, outro), tab).toBe(false);
      expect(isTabVisibleInNav(tab, semPapel), tab).toBe(false);
    }

    const operations: TabType[] = ['integrations', 'automations'];
    for (const tab of operations) {
      expect(isTabVisibleInNav(tab, admin), tab).toBe(true);
      expect(isTabVisibleInNav(tab, gestorCompleto), tab).toBe(true);
      expect(isTabVisibleInNav(tab, outro), tab).toBe(false);
      expect(isTabVisibleInNav(tab, semPapel), tab).toBe(false);
    }

    expect(isTabVisibleInNav('copiloto_ia', admin)).toBe(true);
    expect(isTabVisibleInNav('copiloto_ia', gestorCompleto)).toBe(true);
    expect(isTabVisibleInNav('copiloto_ia', outro)).toBe(true);
    expect(isTabVisibleInNav('copiloto_ia', semPapel)).toBe(false);

    expect(isTabVisibleInNav('commercial_intelligence', admin)).toBe(true);
    expect(isTabVisibleInNav('commercial_intelligence', gestorCompleto)).toBe(true);
    expect(isTabVisibleInNav('commercial_intelligence', outro)).toBe(false);
    expect(isTabVisibleInNav('commercial_intelligence', semPapel)).toBe(false);
  });

  it('aba desconhecida é fail-closed (não vaza na palette)', () => {
    expect(isTabVisibleInNav('aba-inexistente' as TabType, admin)).toBe(false);
    expect(isTabVisibleInNav('aba-inexistente' as TabType, semPapel)).toBe(false);
  });

  it('rail: M09 Administração só para admin; demais módulos seguem visíveis', () => {
    const ids = (permissions: Parameters<typeof getRailModules>[0]) =>
      getRailModules(permissions).map((m) => m.id);

    expect(ids(admin)).toContain('m09');
    expect(ids(gestorCompleto)).not.toContain('m09');
    expect(ids(outro)).not.toContain('m09');
    expect(ids(semPapel)).not.toContain('m09');

    // Módulos com itens abertos não somem para papel sem gates.
    for (const id of ['p01', 'p02', 'p03', 'p04', 'p05', 'p06', 'p07', 'p08', 'm10', 'm11']) {
      expect(ids(semPapel), id).toContain(id);
    }
  });
});
