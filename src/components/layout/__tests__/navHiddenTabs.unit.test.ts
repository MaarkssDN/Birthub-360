import { describe, expect, it } from 'vitest';
import { ALL_MODULES, getVisibleModuleItems } from '../moduleRegistry.js';
import { isNavHiddenTab, NAV_HIDDEN_TABS, NAV_TAB_ALIASES, TAB_META } from '../tabMeta.js';

const ALL_PERMISSIONS = {
  canAccessCommercialIntelligence: true,
  canAccessCopilotoIa: true,
  canManageOperations: true,
  isAdmin: true,
};

// P0 #693 item 6 (handoff 17→02): voice-hub/dialer atrás de legacyModuleGate (503).
// `outbound` saiu de NAV_HIDDEN_TABS em 2026-12-07 (ressalvas R-05): o módulo
// foi removido em 2026-12-06 (D-22) e não existe mais em TAB_META.
describe('nav — módulos no gate MODULE_NOT_READY', () => {
  it('esconde voice-hub e dialer', () => {
    expect([...NAV_HIDDEN_TABS].sort()).toEqual(['dialer', 'voice-hub']);
    expect(isNavHiddenTab('cadence')).toBe(false);
  });

  it('dialer é alias de cadence e não usa mais o rótulo "Discador 3CX"', () => {
    expect(NAV_TAB_ALIASES.dialer).toBe('cadence');
    expect(TAB_META.dialer.label).not.toMatch(/3CX/i);
  });

  it('rótulos remanescentes (palette) marcam indisponível', () => {
    expect(TAB_META['voice-hub'].label).toMatch(/indispon/i);
    expect(TAB_META).not.toHaveProperty('outbound');
  });

  it('registry de módulos não lista nenhum tab escondido, mesmo com todas as permissões', () => {
    const tabs = ALL_MODULES.flatMap((m) =>
      getVisibleModuleItems(m, ALL_PERMISSIONS).map((i) => i.tab),
    );
    for (const hidden of NAV_HIDDEN_TABS) expect(tabs).not.toContain(hidden);
  });
});
