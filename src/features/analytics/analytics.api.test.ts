import { beforeEach, describe, expect, it, vi } from 'vitest';
const { get } = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('../../lib/api.js', () => ({ api: { get } }));

import { analyticsApi, formatMonthLabel, PERIOD_OPTIONS } from './analytics.api.js';

describe('formatMonthLabel', () => {
  it('formata YYYY-MM para rótulo curto pt-BR', () => {
    expect(formatMonthLabel('2026-07')).toBe('jul/26');
    expect(formatMonthLabel('2026-01')).toBe('jan/26');
    expect(formatMonthLabel('2026-12')).toBe('dez/26');
  });

  it('junho formata jun com ano curto', () => {
    expect(formatMonthLabel('2025-06')).toBe('jun/25');
  });

  it('fevereiro formata fev com ano curto', () => {
    expect(formatMonthLabel('2024-02')).toBe('fev/24');
  });

  it('março formata mar com ano curto', () => {
    expect(formatMonthLabel('2026-03')).toBe('mar/26');
  });

  it('entrada inválida volta como veio, sem inventar mês', () => {
    expect(formatMonthLabel('2026-13')).toBe('2026-13');
    expect(formatMonthLabel('2026-00')).toBe('2026-00');
    expect(formatMonthLabel('jul/26')).toBe('jul/26');
    expect(formatMonthLabel('')).toBe('');
  });
});

describe('PERIOD_OPTIONS', () => {
  it('períodos crescentes e sem duplicar', () => {
    expect([...PERIOD_OPTIONS]).toEqual([3, 6, 12, 24]);
  });
});

describe('analyticsApi', () => {
  beforeEach(() => {
    get.mockReset();
    get.mockResolvedValue({});
  });

  it('dashboard pede o período com timeout', async () => {
    await analyticsApi.dashboard(12);
    expect(get).toHaveBeenCalledWith('/api/analytics/dashboard?months=12', {
      timeoutMs: 30_000,
    });
  });

  it('timeline monta só os filtros informados', async () => {
    await analyticsApi.unifiedTimeline({ period: '7d', search: 'ana maria', limit: 20 });
    expect(get.mock.calls[0][0]).toBe(
      '/api/analytics/unified-timeline?period=7d&search=ana+maria&limit=20',
    );
  });

  it('resumo, heatmap e cockpit usam as rotas próprias', async () => {
    await analyticsApi.salesSummary();
    await analyticsApi.productivityHeatmap();
    await analyticsApi.productivityHeatmap(7);
    await analyticsApi.realtimeCockpit();
    expect(get.mock.calls.map((c) => c[0])).toEqual([
      '/api/analytics/sales-summary',
      '/api/analytics/productivity-heatmap?days=30',
      '/api/analytics/productivity-heatmap?days=7',
      '/api/analytics/realtime-cockpit',
    ]);
  });

  it('url de exportação sem filtro não leva query vazia', () => {
    expect(analyticsApi.exportUnifiedTimelineUrl()).toBe('/api/analytics/unified-timeline/export');
    expect(analyticsApi.exportUnifiedTimelineUrl({ outcome: 'failed' })).toBe(
      '/api/analytics/unified-timeline/export?outcome=failed',
    );
  });
});
