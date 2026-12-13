import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { useAnalyticsDashboard, refetch } = vi.hoisted(() => ({
  useAnalyticsDashboard: vi.fn(),
  refetch: vi.fn(),
}));
vi.mock('react-router-dom', () => ({ useNavigate: () => vi.fn() }));
vi.mock('../../../contexts/AuthContext.js', () => ({
  useAuth: () => ({ currentUser: { id: 'u1', name: 'Ana Gestora', role: 'GESTOR' } }),
}));
vi.mock('../../../hooks/useDatabase.js', () => ({ useAnalyticsDashboard }));
vi.mock('../../../hooks/useOnlineStatus.js', () => ({ useOnlineStatus: () => true }));
vi.mock('../../../hooks/useBitrixIntegration.js', () => ({
  useBitrixIntegration: () => ({ bitrixConnections: [] }),
}));
vi.mock('../../../components/ui/useSellerScoreProfile.js', () => ({
  useSellerScoreProfile: () => ({ sellerScore: null, gamificationLoaded: true }),
}));

import { SinglePageDashboard } from './SinglePageDashboard.js';

describe('SinglePageDashboard', () => {
  beforeEach(() => {
    useAnalyticsDashboard.mockReset();
    refetch.mockReset();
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

  it('carregando mostra esqueleto sem KPI inventado', () => {
    useAnalyticsDashboard.mockReturnValue({ data: null, loading: true, error: null, refetch });
    const { container } = render(<SinglePageDashboard />);
    expect(container.querySelector('.animate-pulse')).toBeTruthy();
    expect(screen.queryByText(/Volume em Pipeline/)).toBeNull();
  });
});
