import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const hook = vi.fn();
vi.mock('../../../hooks/useDatabase.js', () => ({
  useRealtimeCockpit: (...args: unknown[]) => hook(...args),
}));

import { RealtimeCockpitWidget } from './RealtimeCockpitWidget.js';

describe('RealtimeCockpitWidget', () => {
  beforeEach(() => {
    hook.mockReset();
  });

  it('mostra métricas reais de hoje e selo SSE', () => {
    hook.mockReturnValue({
      data: {
        leadsToday: 12,
        dealsWonToday: 4,
        wonRevenueToday: 1000,
        activitiesToday: 30,
        conversionRateToday: 33,
        anomaly: null,
      },
      loading: false,
      error: null,
      isLiveConnected: true,
      refetch: vi.fn(),
    });
    render(<RealtimeCockpitWidget />);
    expect(screen.getByText('SSE Live')).toBeTruthy();
    expect(screen.getByText('12')).toBeTruthy();
  });

  it('anomalia detectada mostra alerta com desvio real', () => {
    hook.mockReturnValue({
      data: {
        leadsToday: 2,
        dealsWonToday: 0,
        wonRevenueToday: 0,
        activitiesToday: 3,
        conversionRateToday: 0,
        anomaly: {
          detected: true,
          severity: 'warning',
          title: 'Queda de leads',
          deviationPct: 42,
          message: 'Volume abaixo do esperado.',
        },
      },
      loading: false,
      error: null,
      isLiveConnected: true,
      refetch: vi.fn(),
    });
    render(<RealtimeCockpitWidget />);
    expect(screen.getByText(/Queda de leads \(42% de desvio\)/)).toBeTruthy();
    expect(screen.getByText('Atenção Operacional')).toBeTruthy();
  });

  it('zeros de hoje são mostrados sem alerta inventado', () => {
    hook.mockReturnValue({
      data: { leadsToday: 0, dealsWonToday: 0, wonRevenueToday: 0, activitiesToday: 0, conversionRateToday: 0, anomaly: null },
      loading: false,
      error: null,
      isLiveConnected: true,
      refetch: vi.fn(),
    });
    render(<RealtimeCockpitWidget />);
    expect(screen.queryByText('Atenção Operacional')).toBeNull();
    expect(screen.getByText('SSE Live')).toBeTruthy();
  });

  it('um lead hoje é mostrado', () => {
    hook.mockReturnValue({
      data: { leadsToday: 1, dealsWonToday: 0, wonRevenueToday: 0, activitiesToday: 1, conversionRateToday: 0, anomaly: null },
      loading: false,
      error: null,
      isLiveConnected: true,
      refetch: vi.fn(),
    });
    render(<RealtimeCockpitWidget />);
    expect(screen.getAllByText('1').length).toBeGreaterThan(0);
  });

  it('dois leads hoje são mostrados', () => {
    hook.mockReturnValue({
      data: { leadsToday: 2, dealsWonToday: 0, wonRevenueToday: 0, activitiesToday: 2, conversionRateToday: 0, anomaly: null },
      loading: false,
      error: null,
      isLiveConnected: true,
      refetch: vi.fn(),
    });
    render(<RealtimeCockpitWidget />);
    expect(screen.getAllByText('2').length).toBeGreaterThan(0);
  });

  it('carregando sem dados não mostra métrica', () => {
    hook.mockReturnValue({ data: null, loading: true, error: null, isLiveConnected: false, refetch: vi.fn() });
    render(<RealtimeCockpitWidget />);
    expect(screen.queryByText('SSE Live')).toBeNull();
  });

  it('sem SSE mostra polling, sem fingir live', () => {
    hook.mockReturnValue({
      data: { leadsToday: 0, dealsWonToday: 0, wonRevenueToday: 0, activitiesToday: 0, conversionRateToday: 0, anomaly: null },
      loading: false,
      error: null,
      isLiveConnected: false,
      refetch: vi.fn(),
    });
    render(<RealtimeCockpitWidget />);
    expect(screen.getByText('Polling Ativo')).toBeTruthy();
    expect(screen.queryByText('SSE Live')).toBeNull();
  });

  it('erro mostra falha com retry', () => {
    const refetch = vi.fn();
    hook.mockReturnValue({ data: null, loading: false, error: 'x', isLiveConnected: false, refetch });
    render(<RealtimeCockpitWidget />);
    expect(screen.getByText(/Falha ao sincronizar cockpit/)).toBeTruthy();
    fireEvent.click(screen.getByTitle('Tentar novamente'));
    expect(refetch).toHaveBeenCalled();
  });
});
