import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const heatmap = readFileSync(
  'src/features/dashboard/components/ProductivityHeatmapWidget.tsx',
  'utf8',
);
const timeline = readFileSync(
  'src/features/dashboard/components/UnifiedTimelineWidget.tsx',
  'utf8',
);
const singlePage = readFileSync(
  'src/features/dashboard/components/SinglePageDashboard.tsx',
  'utf8',
);

describe('grupos de filtro de dashboard com label e estado (Nara 38)', () => {
  it('heatmap: grupo nomeado e aria-pressed nas 5 camadas', () => {
    expect(heatmap).toContain('aria-label="Camada do heatmap"');
    expect(heatmap.match(/aria-pressed=\{metric ===/g)).toHaveLength(5);
  });

  it('timeline: período, tipo e resultado nomeados com aria-pressed', () => {
    for (const label of ['Período da timeline', 'Tipo de registro', 'Resultado']) {
      expect(timeline).toContain(`aria-label="${label}"`);
    }
    // período + tipo (map) + resultado (map) usam isSelected; "Todos" x2 explícito
    expect(timeline.match(/aria-pressed=\{isSelected\}/g)).toHaveLength(3);
    expect(timeline).toContain("aria-pressed={entityType === 'all'}");
    expect(timeline).toContain("aria-pressed={outcome === 'all'}");
  });

  it('perfil operacional: grupo nomeado com aria-pressed', () => {
    expect(singlePage).toContain('aria-label="Perfil operacional"');
    expect(singlePage).toContain('aria-pressed={isSelected}');
  });
});
