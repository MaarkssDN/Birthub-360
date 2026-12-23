import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(`${process.cwd()}/${p}`, 'utf8');

describe('error states dashboards (Nara 38)', () => {
  it('erros de widget anunciam role=alert com retry nomeado', () => {
    const heatmap = read('src/features/dashboard/components/ProductivityHeatmapWidget.tsx');
    expect(heatmap).toContain('<span role="alert"');
    expect(heatmap).toContain('aria-label="Tentar novamente"');
    const cockpit = read('src/features/dashboard/components/RealtimeCockpitWidget.tsx');
    expect(cockpit).toContain('role="alert"');
    expect(cockpit).toContain('aria-label="Tentar novamente"');
    const timeline = read('src/features/dashboard/components/UnifiedTimelineWidget.tsx');
    expect(timeline).toContain('<span role="alert">{error}</span>');
    const aiConfig = read('src/features/dashboard/components/AIConfigCenter.tsx');
    expect(aiConfig).toContain('role="alert"');
  });

  it('erro de página anuncia título+mensagem, retry fora da live region', () => {
    const single = read('src/features/dashboard/components/SinglePageDashboard.tsx');
    const alertAt = single.indexOf('<div role="alert"');
    const retryAt = single.indexOf('onClick={() => refetch()}', alertAt);
    expect(alertAt).toBeGreaterThan(-1);
    expect(single.slice(alertAt, retryAt)).toContain('Falha ao carregar indicadores comerciais');
    expect(single.slice(alertAt, retryAt)).toContain('</div>');
  });

  it('erros analytics anunciam role=alert mantendo retry', () => {
    for (const file of [
      'src/features/analytics/components/Analytics.tsx',
      'src/features/analytics/components/WinLossAnalysis.tsx',
    ]) {
      const src = read(file);
      expect(src).toContain('<div role="alert">');
      expect(src).toContain('Tentar novamente');
    }
  });
});
