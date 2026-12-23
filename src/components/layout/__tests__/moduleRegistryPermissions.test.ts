import { describe, expect, it } from 'vitest';
import {
  getModuleById,
  getRailModules,
  getVisibleModuleItems,
  isModuleNavItemActive,
  navQueryMatches,
  resolveModuleHome,
  type ModuleNavPermissions,
} from '../moduleRegistry.js';

// Gates de navegação alinhados aos gates de rota (AppLayout RequireRole):
// - P05 forecast/metas/pipeline_ponderado: COMMERCIAL_INTELLIGENCE_ROLES (ADMIN/GESTOR)
// - P08 mesa-tratamento: MESA_TRATAMENTO_ROLES (ADMIN/GESTOR/CLOSER/SDR)
// - P07 integrations/automations: operations (ADMIN/GESTOR), bitrix livre
const VISUALIZADOR: ModuleNavPermissions = {};
const SDR: ModuleNavPermissions = {
  canAccessCopilotoIa: true,
  canAccessMesaTratamento: true,
};
const GESTOR: ModuleNavPermissions = {
  canAccessCommercialIntelligence: true,
  canAccessCopilotoIa: true,
  canAccessMesaTratamento: true,
  canManageOperations: true,
};
const ADMIN: ModuleNavPermissions = { ...GESTOR, isAdmin: true };

const railIds = (p: ModuleNavPermissions) => getRailModules(p).map((m) => m.id);

describe('moduleRegistry — gates de navegação por permissão', () => {
  it('VISUALIZADOR não vê itens P05 nem P08 e os módulos saem do rail', () => {
    expect(getVisibleModuleItems(getModuleById('p05'), VISUALIZADOR)).toEqual([]);
    expect(getVisibleModuleItems(getModuleById('p08'), VISUALIZADOR)).toEqual([]);
    expect(railIds(VISUALIZADOR)).not.toContain('p05');
    expect(railIds(VISUALIZADOR)).not.toContain('p08');
  });

  it('SDR vê P08 (mesa) mas não P05 (commercial intelligence é ADMIN/GESTOR)', () => {
    expect(getVisibleModuleItems(getModuleById('p08'), SDR).map((i) => i.tab)).toEqual([
      'mesa-tratamento',
    ]);
    expect(railIds(SDR)).toContain('p08');
    expect(railIds(SDR)).not.toContain('p05');
    expect(resolveModuleHome(getModuleById('p05'), SDR)).toBeNull();
  });

  it('home gated cai para o primeiro item visível: P07 sem operations entra por /app/bitrix', () => {
    expect(resolveModuleHome(getModuleById('p07'), VISUALIZADOR)).toBe('/app/bitrix');
    expect(resolveModuleHome(getModuleById('p07'), SDR)).toBe('/app/bitrix');
    expect(resolveModuleHome(getModuleById('p07'), GESTOR)).toBe('/app/integrations');
    expect(railIds(VISUALIZADOR)).toContain('p07');
  });

  it('GESTOR e ADMIN veem P05/P08 com a home declarada', () => {
    for (const p of [GESTOR, ADMIN]) {
      expect(getVisibleModuleItems(getModuleById('p05'), p)).toHaveLength(3);
      expect(resolveModuleHome(getModuleById('p05'), p)).toBe('/app/forecast');
      expect(resolveModuleHome(getModuleById('p08'), p)).toBe('/app/mesa-tratamento');
      expect(railIds(p)).toEqual(
        expect.arrayContaining(['p01', 'p02', 'p03', 'p04', 'p05', 'p06', 'p07', 'p08', 'm09']),
      );
    }
  });

  it('M10 mobile e M11 externo seguem no rail para qualquer permissão', () => {
    for (const p of [VISUALIZADOR, SDR, GESTOR, ADMIN]) {
      expect(railIds(p)).toContain('m10');
      expect(railIds(p)).toContain('m11');
      expect(resolveModuleHome(getModuleById('m11'), p)).toBe('/social-selling');
    }
  });

  it('módulos sem gate seguem visíveis com a home declarada', () => {
    expect(resolveModuleHome(getModuleById('p01'), VISUALIZADOR)).toBe('/app/crm');
    expect(resolveModuleHome(getModuleById('m09'), VISUALIZADOR)).toBe('/app/settings');
    expect(getVisibleModuleItems(getModuleById('m09'), VISUALIZADOR).map((i) => i.tab)).toEqual([
      'settings',
    ]);
  });
});

describe('estado ativo do painel — query casa por parâmetro exato', () => {
  const items = getModuleById('p01').items;
  const base = items.find((i) => i.tab === 'contacts' && !i.query);
  const decisores = items.find((i) => i.query === 'view=decisores');

  it('fixtures existem no registry', () => {
    expect(base).toBeDefined();
    expect(decisores).toBeDefined();
  });

  it('?view=decisores acende só o item de decisores e apaga o base', () => {
    if (!base || !decisores) throw new Error('fixture ausente');
    expect(isModuleNavItemActive(decisores, items, 'contacts', '?view=decisores')).toBe(true);
    expect(isModuleNavItemActive(base, items, 'contacts', '?view=decisores')).toBe(false);
    expect(isModuleNavItemActive(base, items, 'contacts', '')).toBe(true);
  });

  it('substring não casa: view=decisores2, xview=decisores e q=view=decisores', () => {
    if (!base || !decisores) throw new Error('fixture ausente');
    for (const search of ['?view=decisores2', '?xview=decisores', '?q=view%3Ddecisores']) {
      expect(isModuleNavItemActive(decisores, items, 'contacts', search)).toBe(false);
      expect(isModuleNavItemActive(base, items, 'contacts', search)).toBe(true);
    }
  });

  it('parâmetro exato entre outros e valor repetido casam', () => {
    expect(navQueryMatches('?page=2&view=decisores', 'view=decisores')).toBe(true);
    expect(navQueryMatches('?view=grupos&view=decisores', 'view=decisores')).toBe(true);
    expect(navQueryMatches('view=decisores', 'view=decisores')).toBe(true);
    expect(navQueryMatches('', 'view=decisores')).toBe(false);
  });
});
