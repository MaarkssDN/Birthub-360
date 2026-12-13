import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const get = vi.fn();
const post = vi.fn();
const dashboard = vi.fn();
vi.mock('../../../lib/api.js', () => ({
  api: {
    get: (...args: unknown[]) => get(...args),
    post: (...args: unknown[]) => post(...args),
  },
}));
vi.mock('../analytics.api.js', async (importOriginal) => {
  const original = await importOriginal<typeof import('../analytics.api.js')>();
  return { ...original, analyticsApi: { dashboard: (...args: unknown[]) => dashboard(...args) } };
});

import { WinLossAnalysis } from './WinLossAnalysis.js';

describe('WinLossAnalysis', () => {
  beforeEach(() => {
    get.mockReset();
    post.mockReset();
    dashboard.mockReset();
    get.mockResolvedValue({ success: true, data: null });
  });

  it('mostra contexto numérico real do snapshot sem rodar IA', async () => {
    dashboard.mockResolvedValue({
      isEmpty: false,
      overview: { closedThisMonth: 7, lostThisMonth: 3 },
      lostReasons: [{ label: 'Preço', count: 2 }],
    });
    render(<WinLossAnalysis />);
    expect(await screen.findByText('Ganhos no mês')).toBeTruthy();
    expect(screen.getByText('7')).toBeTruthy();
    expect(screen.getByText('Preço (2)')).toBeTruthy();
    expect(post).not.toHaveBeenCalled();
  });

  it('mostra perdidos reais do snapshot', async () => {
    dashboard.mockResolvedValue({
      isEmpty: false,
      overview: { closedThisMonth: 7, lostThisMonth: 3 },
      lostReasons: [],
    });
    render(<WinLossAnalysis />);
    expect(await screen.findByText('Perdidos no mês')).toBeTruthy();
    expect(screen.getByText('3')).toBeTruthy();
  });

  it('zeros do snapshot são valores reais', async () => {
    dashboard.mockResolvedValue({
      isEmpty: false,
      overview: { closedThisMonth: 0, lostThisMonth: 0 },
      lostReasons: [],
    });
    render(<WinLossAnalysis />);
    expect(await screen.findByText('Ganhos no mês')).toBeTruthy();
    expect(screen.getAllByText('0').length).toBeGreaterThan(0);
  });

  it('só o principal motivo de perda aparece', async () => {
    dashboard.mockResolvedValue({
      isEmpty: false,
      overview: { closedThisMonth: 7, lostThisMonth: 3 },
      lostReasons: [
        { label: 'Preço', count: 2 },
        { label: 'Prazo', count: 1 },
      ],
    });
    render(<WinLossAnalysis />);
    expect(await screen.findByText('Preço (2)')).toBeTruthy();
    expect(screen.queryByText('Prazo (1)')).toBeNull();
  });

  it('um ganho e uma perda são valores reais', async () => {
    dashboard.mockResolvedValue({
      isEmpty: false,
      overview: { closedThisMonth: 1, lostThisMonth: 1 },
      lostReasons: [],
    });
    render(<WinLossAnalysis />);
    expect(await screen.findByText('Ganhos no mês')).toBeTruthy();
    expect(screen.getAllByText('1').length).toBeGreaterThan(0);
  });

  it('snapshot vazio não inventa números', async () => {
    dashboard.mockResolvedValue({ isEmpty: true, overview: {}, lostReasons: [] });
    render(<WinLossAnalysis />);
    expect(await screen.findByText(/Análise Inteligente/)).toBeTruthy();
    expect(screen.queryByText('Ganhos no mês')).toBeNull();
  });

  it('falha do snapshot não inventa contexto', async () => {
    dashboard.mockRejectedValue(new Error('sem snapshot'));
    render(<WinLossAnalysis />);
    expect(await screen.findByText(/Análise Inteligente/)).toBeTruthy();
    expect(screen.queryByText('Ganhos no mês')).toBeNull();
  });

  it('rodar análise chama a API e mostra seções', async () => {
    dashboard.mockResolvedValue({ isEmpty: true, overview: {}, lostReasons: [] });
    post.mockResolvedValue({ analysis: '1. Vitórias\nFuncionou bem' });
    render(<WinLossAnalysis />);
    fireEvent.click(await screen.findByText(/Gerar Análise Agora/));
    expect(await screen.findByText('Vitórias')).toBeTruthy();
    expect(post).toHaveBeenCalledWith('/api/intelligence/win-loss-analysis', {});
  });

  it('falha ao rodar mostra erro, sem análise inventada', async () => {
    dashboard.mockResolvedValue({ isEmpty: true, overview: {}, lostReasons: [] });
    post.mockRejectedValue(new Error('IA indisponível'));
    render(<WinLossAnalysis />);
    fireEvent.click(await screen.findByText(/Gerar Análise Agora/));
    expect(await screen.findByText('IA indisponível')).toBeTruthy();
  });
});
