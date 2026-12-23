import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const dashboard = vi.fn();

vi.mock('@/features/analytics/analytics.api.js', () => ({
  analyticsApi: { dashboard: (...args: unknown[]) => dashboard(...args) },
  formatMonthLabel: (m: string) => m,
  PERIOD_OPTIONS: [3, 6, 12],
}));
vi.mock('@/features/analytics/components/CohortAnalysis.js', () => ({
  CohortAnalysis: () => null,
}));
vi.mock('@/features/analytics/components/DashboardExtensions.js', () => ({
  AgentPerformanceWidget: () => null,
  HeatmapWidget: () => null,
  LostReasonsWidget: () => null,
  TmqTile: () => null,
}));
vi.mock('@/components/charts/index.js', () => ({
  BarChart: () => null,
  LineChart: () => null,
}));

import { Analytics } from '@/features/analytics/components/Analytics.js';

afterEach(() => cleanup());
beforeEach(() => {
  dashboard.mockReset();
});

describe('Analytics — estados canônicos', () => {
  it('loading inicial é anunciado (role=status + aria-busy)', () => {
    dashboard.mockReturnValue(new Promise(() => {}));
    render(React.createElement(Analytics));
    const status = screen.getByRole('status');
    expect(status).toHaveAttribute('aria-busy', 'true');
    expect(status).toHaveTextContent('Carregando métricas');
  });

  it('erro sem dados vira role=alert com retry que recupera para o vazio confirmado', async () => {
    dashboard.mockRejectedValueOnce(new Error('Serviço indisponível'));
    render(React.createElement(Analytics));
    expect(await screen.findByRole('alert')).toHaveTextContent('Erro ao carregar métricas');
    dashboard.mockResolvedValueOnce({ isEmpty: true, monthly: [] });
    fireEvent.click(screen.getByRole('button', { name: /Tentar novamente/ }));
    expect(await screen.findByText('Ainda não há dados para analisar')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Ainda não há dados para analisar');
  });
});
