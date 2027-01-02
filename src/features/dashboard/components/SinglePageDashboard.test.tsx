import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { useAnalyticsDashboard, refetch, useOnlineStatus } = vi.hoisted(() => ({
  useAnalyticsDashboard: vi.fn(),
  refetch: vi.fn(),
  useOnlineStatus: vi.fn(),
}));
vi.mock('react-router-dom', () => ({ useNavigate: () => vi.fn() }));
vi.mock('../../../contexts/AuthContext.js', () => ({
  useAuth: () => ({ currentUser: { id: 'u1', name: 'Ana Gestora', role: 'GESTOR' } }),
}));
vi.mock('../../../hooks/useDatabase.js', () => ({ useAnalyticsDashboard }));
vi.mock('../../../hooks/useOnlineStatus.js', () => ({ useOnlineStatus }));
vi.mock('../../../hooks/useBitrixIntegration.js', () => ({
  useBitrixIntegration: () => ({ bitrixConnections: [] }),
}));
vi.mock('../../../components/ui/useSellerScoreProfile.js', () => ({
  useSellerScoreProfile: () => ({ sellerScore: null, gamificationLoaded: true }),
}));

vi.mock('./RealtimeCockpitWidget.js', () => ({ RealtimeCockpitWidget: () => null }));
vi.mock('./ProductivityHeatmapWidget.js', () => ({ ProductivityHeatmapWidget: () => null }));
vi.mock('./UnifiedTimelineWidget.js', () => ({ UnifiedTimelineWidget: () => null }));
vi.mock('../../../components/CommercialJourneyStream.js', () => ({
  CommercialJourneyStream: () => null,
}));
vi.mock('../../../components/onboarding/FirstStepsChecklist.js', () => ({
  FirstStepsChecklist: () => null,
}));

import { SinglePageDashboard } from './SinglePageDashboard.js';

describe('SinglePageDashboard', () => {
  beforeEach(() => {
    useAnalyticsDashboard.mockReset();
    refetch.mockReset();
    useOnlineStatus.mockReturnValue(true);
  });

  it('erro mostra mensagem e retry chama refetch', () => {
    useAnalyticsDashboard.mockReturnValue({
      data: null,
      loading: false,
      error: 'servidor indisponível',
      refetch,
    });
    render(<SinglePageDashboard />);
    expect(screen.getByText('Falha ao carregar indicadores comerciais')).toBeTruthy();
    expect(screen.getByText('servidor indisponível')).toBeTruthy();
    fireEvent.click(screen.getByText('Tentar novamente'));
    expect(refetch).toHaveBeenCalled();
  });

  it('pronto mostra saudação e KPI real de pipeline', () => {
    useAnalyticsDashboard.mockReturnValue({
      data: {
        overview: {
          pipelineValue: 150000,
          totalLeads: 12,
          conversionRate: 25,
          pendingActivities: 3,
          closedThisMonth: 4,
          totalCompanies: 8,
          wonRevenueThisMonth: 50000,
        },
        funnel: [],
        byTemperature: [],
      },
      loading: false,
      error: null,
      refetch,
    });
    render(<SinglePageDashboard />);
    expect(screen.getByTestId('dashboard-greeting').textContent).toContain('Ana');
    expect(screen.getByText(/150\.000/)).toBeTruthy();
    expect(screen.getByText(/12 oportunidades ativas/)).toBeTruthy();
  });

  it('offline declara Modo Offline em vez de fingir conexão', () => {
    useOnlineStatus.mockReturnValue(false);
    useAnalyticsDashboard.mockReturnValue({
      data: {
        overview: {
          pipelineValue: 0,
          totalLeads: 0,
          conversionRate: 0,
          pendingActivities: 0,
          closedThisMonth: 0,
          totalCompanies: 0,
          wonRevenueThisMonth: 0,
        },
        funnel: [],
        byTemperature: [],
      },
      loading: false,
      error: null,
      refetch,
    });
    render(<SinglePageDashboard />);
    expect(screen.getByText('Modo Offline')).toBeTruthy();
    expect(screen.queryByText('Rede Conectada')).toBeNull();
  });

  it('online declara Rede Conectada', () => {
    useAnalyticsDashboard.mockReturnValue({
      data: {
        overview: {
          pipelineValue: 0,
          totalLeads: 0,
          conversionRate: 0,
          pendingActivities: 0,
          closedThisMonth: 0,
          totalCompanies: 0,
          wonRevenueThisMonth: 0,
        },
        funnel: [],
        byTemperature: [],
      },
      loading: false,
      error: null,
      refetch,
    });
    render(<SinglePageDashboard />);
    expect(screen.getByText('Rede Conectada')).toBeTruthy();
    expect(screen.queryByText('Modo Offline')).toBeNull();
  });

  it('carregando mostra esqueleto sem KPI inventado', () => {
    useAnalyticsDashboard.mockReturnValue({ data: null, loading: true, error: null, refetch });
    const { container } = render(<SinglePageDashboard />);
    expect(container.querySelector('.animate-pulse')).toBeTruthy();
    expect(screen.queryByText(/Volume em Pipeline/)).toBeNull();
  });

  it('sem overview mostra — nos KPIs, não zero fictício', () => {
    useAnalyticsDashboard.mockReturnValue({
      data: { overview: undefined, funnel: [], byTemperature: [] },
      loading: false,
      error: null,
      refetch,
    });
    render(<SinglePageDashboard />);
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(3);
    expect(screen.queryByText('0.0%')).toBeNull();
    expect(screen.queryByText(/0 oportunidades ativas/)).toBeNull();
  });

  it('zero real continua zero', () => {
    useAnalyticsDashboard.mockReturnValue({
      data: {
        overview: {
          pipelineValue: 0,
          totalLeads: 0,
          conversionRate: 0,
          pendingActivities: 0,
          closedThisMonth: 0,
          totalCompanies: 0,
          wonRevenueThisMonth: 0,
        },
        funnel: [],
        byTemperature: [],
      },
      loading: false,
      error: null,
      refetch,
    });
    render(<SinglePageDashboard />);
    expect(screen.getByText('0.0%')).toBeTruthy();
    expect(screen.getByText(/0 oportunidades ativas/)).toBeTruthy();
  });
});
