import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(`${process.cwd()}/${p}`, 'utf8');

describe('empty states dashboards (Nara 38)', () => {
  it('cohort vazio anuncia status com orientação', () => {
    const src = read('src/features/analytics/components/CohortAnalysis.tsx');
    expect(src).toContain('role="status"');
    expect(src).toContain('conversão por mês aparece aqui');
  });
  it('glowchart vazio anuncia status como o erro', () => {
    const src = read('src/features/analytics/components/GlowChart.tsx');
    expect(src.match(/role="status"/g)?.length).toBeGreaterThanOrEqual(2);
    expect(src).toContain('Sem dados suficientes ainda.');
  });
  it('feed vazio anuncia status com orientação', () => {
    const src = read('src/features/dashboard/components/RealtimeFeed.tsx');
    expect(src).toContain('Nenhuma atividade recente.');
    expect(src).toContain('aparecem aqui em tempo real');
  });
});
