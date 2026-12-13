import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { dashboard } = vi.hoisted(() => ({ dashboard: vi.fn() }));
vi.mock('../analytics.api.js', () => ({
  analyticsApi: { dashboard },
  formatMonthLabel: (m: string) => m,
  PERIOD_OPTIONS: [3, 6, 12, 24],
}));
vi.mock('./DashboardExtensions.js', () => ({
  AgentPerformanceWidget: () => null,
  HeatmapWidget: () => null,
  LostReasonsWidget: () => null,
  TmqTile: () => null,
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

  it('carregando declara espera sem KPI', () => {
    dashboard.mockReturnValue(new Promise(() => {}));
    render(<Analytics />);
    expect(screen.getByText(/Carregando métricas/)).toBeTruthy();
    expect(screen.queryByText('Leads em aberto')).toBeNull();
  });

  it('erro mostra mensagem e retry recarrega', async () => {
    dashboard.mockRejectedValueOnce(new Error('falha de rede'));
    dashboard.mockResolvedValue({ isEmpty: true, monthly: [] });
    render(<Analytics />);
    expect(await screen.findByText('falha de rede')).toBeTruthy();
    fireEvent.click(screen.getByText('Tentar novamente'));
    expect(await screen.findByText('Ainda não há dados para analisar')).toBeTruthy();
  });

  it('pronto mostra KPIs reais e TMQ ausente como traço', async () => {
    dashboard.mockResolvedValue({
      isEmpty: false,
      overview: {
        totalLeads: 42,
        conversionRate: 25,
        closedThisMonth: 9,
        lostThisMonth: 2,
        overdueActivities: 1,
        pendingActivities: 5,
      },
      tmqMetric: null,
      funnel: [],
      monthly: [],
      activitiesByType: [],
      activitiesByStatus: [],
      byOwner: [],
      byTemperature: [],
      bySource: [],
      callHeatmap: [],
      performanceReport: [],
      lostReasons: [],
    });
    render(<Analytics />);
    expect(await screen.findByText('Leads em aberto')).toBeTruthy();
    expect(screen.getByText('42')).toBeTruthy();
    expect(screen.getByText('25.0%')).toBeTruthy();
    expect(screen.getByText('—')).toBeTruthy();
  });

  it('tabela-gêmea do funil mostra os valores sem depender de cor', async () => {
    dashboard.mockResolvedValue({
      isEmpty: false,
      overview: {
        totalLeads: 10,
        conversionRate: 10,
        closedThisMonth: 1,
        lostThisMonth: 0,
        overdueActivities: 0,
        pendingActivities: 0,
      },
      tmqMetric: 2,
      funnel: [{ label: 'Qualificação', count: 7, conversionFromPrevious: 70 }],
      monthly: [],
      activitiesByType: [],
      activitiesByStatus: [],
      byOwner: [],
      byTemperature: [],
      bySource: [],
      callHeatmap: [],
      performanceReport: [],
      lostReasons: [],
    });
    render(<Analytics />);
    await screen.findByText('Funil Comercial');
    expect(screen.queryByText('Qualificação')).toBeNull();
    fireEvent.click(screen.getAllByTitle('Ver como tabela')[0]);
    expect(screen.getByText('Qualificação')).toBeTruthy();
    expect(screen.getByText('70.0%')).toBeTruthy();
  });

  it('pronto mostra as seções de decisão', async () => {
    dashboard.mockResolvedValue({
      isEmpty: false,
      overview: {
        totalLeads: 10,
        conversionRate: 10,
        closedThisMonth: 1,
        lostThisMonth: 0,
        overdueActivities: 0,
        pendingActivities: 0,
      },
      tmqMetric: 2,
      funnel: [],
      monthly: [],
      activitiesByType: [],
      activitiesByStatus: [],
      byOwner: [],
      byTemperature: [],
      bySource: [],
      callHeatmap: [],
      performanceReport: [],
      lostReasons: [],
    });
    render(<Analytics />);
    expect(await screen.findByText(/Principais Motivos de Perda/)).toBeTruthy();
    expect(screen.getByText(/Tempo Médio de Qualificação/)).toBeTruthy();
    expect(screen.getByText(/Performance: IA vs Humanos/)).toBeTruthy();
  });

  it('trocar período busca o novo período', async () => {
    dashboard.mockResolvedValue({ isEmpty: true, monthly: [] });
    render(<Analytics />);
    await screen.findByText('Ainda não há dados para analisar');
    fireEvent.click(screen.getByText('12m'));
    expect(dashboard).toHaveBeenCalledWith(12);
  });

  it('período de 24 meses busca 24', async () => {
    dashboard.mockResolvedValue({ isEmpty: true, monthly: [] });
    render(<Analytics />);
    await screen.findByText('Ainda não há dados para analisar');
    fireEvent.click(screen.getByText('24m'));
    expect(dashboard).toHaveBeenCalledWith(24);
  });

  it('período de 3 meses busca 3', async () => {
    dashboard.mockResolvedValue({ isEmpty: true, monthly: [] });
    render(<Analytics />);
    await screen.findByText('Ainda não há dados para analisar');
    fireEvent.click(screen.getByText('3m'));
    expect(dashboard).toHaveBeenCalledWith(3);
  });
});
