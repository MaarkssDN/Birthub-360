import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const src = readFileSync(
  'src/features/commercial-intelligence/components/DailyPlanHub.tsx',
  'utf8',
);

describe('DailyPlanHub tabs aria (Ema 32)', () => {
  it('tablist nomeada com tab selected/controls', () => {
    expect(src).toContain('role="tablist" aria-label="Abas do plano diário"');
    expect(src).toContain('role="tab"');
    expect(src).toContain('aria-selected={active}');
    expect(src).toContain('aria-controls={`daily-plan-panel-${tab.id}`}');
  });
  it('4 painéis tabpanel rotulados pela aba', () => {
    for (const id of ['daily', 'roteiro', 'iacoach', 'pauta1to1']) {
      expect(src).toContain(`id="daily-plan-panel-${id}" role="tabpanel" aria-labelledby="daily-plan-tab-${id}"`);
    }
  });
});
