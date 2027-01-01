import { describe, expect, it } from 'vitest';
import { KPIS_METADATA, ROLE_DEFAULT_TEMPLATES, WIDGETS_METADATA } from './useDashboardLayout.js';

// Invariantes dos templates por papel: widget/KPI citado precisa existir no
// catálogo, sem duplicar, e o topo comporta no máximo 4 KPIs (regra do hook).
describe('useDashboardLayout templates', () => {
  it('todo widget/KPI dos templates existe no catálogo', () => {
    for (const template of Object.values(ROLE_DEFAULT_TEMPLATES)) {
      for (const widget of template.activeWidgets) {
        expect(WIDGETS_METADATA[widget]).toBeDefined();
        expect(WIDGETS_METADATA[widget].id).toBe(widget);
      }
      for (const kpi of template.visibleKpis) {
        expect(KPIS_METADATA[kpi]).toBeDefined();
        expect(KPIS_METADATA[kpi].id).toBe(kpi);
      }
    }
  });

  it('sem duplicados e com pelo menos 1 widget e 1 KPI por papel', () => {
    for (const template of Object.values(ROLE_DEFAULT_TEMPLATES)) {
      expect(new Set(template.activeWidgets).size).toBe(template.activeWidgets.length);
      expect(new Set(template.visibleKpis).size).toBe(template.visibleKpis.length);
      expect(template.activeWidgets.length).toBeGreaterThanOrEqual(1);
      expect(template.visibleKpis.length).toBeGreaterThanOrEqual(1);
      expect(template.visibleKpis.length).toBeLessThanOrEqual(4);
    }
  });

  it('catálogos têm nome/label e descrição preenchidos', () => {
    for (const widget of Object.values(WIDGETS_METADATA)) {
      expect(widget.name.length).toBeGreaterThan(0);
      expect(widget.description.length).toBeGreaterThan(0);
    }
    for (const kpi of Object.values(KPIS_METADATA)) {
      expect(kpi.label.length).toBeGreaterThan(0);
      expect(kpi.description.length).toBeGreaterThan(0);
    }
  });
});
