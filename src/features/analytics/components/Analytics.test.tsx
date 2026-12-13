import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { dashboard } = vi.hoisted(() => ({ dashboard: vi.fn() }));
vi.mock('../analytics.api.js', () => ({
  analyticsApi: { dashboard },
  formatMonthLabel: (m: string) => m,
  PERIOD_OPTIONS: [3, 6, 12, 24],
}));
vi.mock('./CohortAnalysis.js', () => ({ CohortAnalysis: () => null }));
vi.mock('../../../components/charts/index.js', () => ({
  BarChart: () => null,
  LineChart: () => null,
}));

import { Analytics } from './Analytics.js';

describe('Analytics', () => {
  beforeEach(() => {
    dashboard.mockReset();
  });

  it('vazio honesto sem inventar indicadores', async () => {
    dashboard.mockResolvedValue({ isEmpty: true, monthly: [] });
    render(<Analytics />);
    expect(await screen.findByText('Ainda não há dados para analisar')).toBeTruthy();
    expect(dashboard).toHaveBeenCalledWith(6);
  });

  it('erro mostra mensagem e retry recarrega', async () => {
    dashboard.mockRejectedValueOnce(new Error('falha de rede'));
    dashboard.mockResolvedValue({ isEmpty: true, monthly: [] });
    render(<Analytics />);
    expect(await screen.findByText('falha de rede')).toBeTruthy();
    fireEvent.click(screen.getByText('Tentar novamente'));
    expect(await screen.findByText('Ainda não há dados para analisar')).toBeTruthy();
  });

  it('trocar período busca o novo período', async () => {
    dashboard.mockResolvedValue({ isEmpty: true, monthly: [] });
    render(<Analytics />);
    await screen.findByText('Ainda não há dados para analisar');
    fireEvent.click(screen.getByText('12m'));
    expect(dashboard).toHaveBeenCalledWith(12);
  });
});
