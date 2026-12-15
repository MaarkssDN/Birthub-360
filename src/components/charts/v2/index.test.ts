import { describe, expect, it } from 'vitest';
import * as theme from './chartThemeV2.js';
import * as barrel from './index.js';

describe('charts/v2 barrel', () => {
  it('reexporta o tema sem duplicar valores', () => {
    expect(barrel.SERIES_V2).toBe(theme.SERIES_V2);
    expect(barrel.INK_V2).toBe(theme.INK_V2);
    expect(barrel.tooltipStyleV2).toBe(theme.tooltipStyleV2);
    expect(barrel.REFERENCE_V2).toBe(theme.REFERENCE_V2);
  });

  it('expõe as cinco cores nomeadas', () => {
    for (const color of [
      barrel.CHART_V2_PRIMARY,
      barrel.CHART_V2_SECONDARY,
      barrel.CHART_V2_POSITIVE,
      barrel.CHART_V2_WARNING,
      barrel.CHART_V2_CRITICAL,
    ]) {
      expect(color).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });
});
