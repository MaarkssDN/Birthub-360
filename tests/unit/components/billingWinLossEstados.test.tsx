import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const apiGet = vi.fn();
const apiPost = vi.fn();
const dashboard = vi.fn();

vi.mock('@/lib/api.js', () => ({
  api: {
    get: (...args: unknown[]) => apiGet(...args),
    post: (...args: unknown[]) => apiPost(...args),
  },
}));
vi.mock('@/features/analytics/analytics.api.js', () => ({
  analyticsApi: { dashboard: (...args: unknown[]) => dashboard(...args) },
  formatMonthLabel: (m: string) => m,
  PERIOD_OPTIONS: [3, 6, 12],
}));
vi.mock('recharts', () => ({
  Bar: () => null,
  BarChart: () => null,
  CartesianGrid: () => null,
  ResponsiveContainer: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  Tooltip: () => null,
  XAxis: () => null,
  YAxis: () => null,
}));

import { WinLossAnalysis } from '@/features/analytics/components/WinLossAnalysis.js';
import { Billing } from '@/features/billing/components/Billing.js';

afterEach(() => {
  cleanup();
});
beforeEach(() => {
  apiGet.mockReset();
  apiPost.mockReset();
  dashboard.mockReset();
  dashboard.mockResolvedValue({ isEmpty: true, monthly: [], lostReasons: [] });
});

describe('Billing — estados canônicos', () => {
  it('loading anunciado; erro sem dados vira alert com retry para o vazio confirmado', async () => {
    apiGet.mockRejectedValueOnce(new Error('gateway fora'));
    render(React.createElement(Billing));
    expect(await screen.findByRole('alert')).toHaveTextContent('Erro ao carregar consumo');
    apiGet.mockResolvedValueOnce({ isEmpty: true, daily: [] });
    fireEvent.click(screen.getByRole('button', { name: /Tentar novamente/ }));
    expect(await screen.findByText('Nenhuma chamada de IA no período')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Nenhuma chamada de IA no período');
  });
});

describe('WinLossAnalysis — falha não apaga análise anterior', () => {
  it('erro ao rodar de novo mantém resultado com banner stale', async () => {
    apiGet.mockResolvedValue({
      success: true,
      data: {
        id: 'r1',
        content: '1. O que funcionou\nFollow-up rápido venceu.',
        source: 'WEEKLY_WIN_LOSS_AUTO',
        createdAt: '2026-12-12T22:00:00.000Z',
      },
    });
    render(React.createElement(WinLossAnalysis));
    expect(await screen.findByText(/Follow-up rápido venceu/)).toBeInTheDocument();
    apiPost.mockRejectedValueOnce(new Error('LLM indisponível'));
    fireEvent.click(screen.getAllByRole('button', { name: /Rodar Análise/ })[0]);
    expect(await screen.findByTestId('feedback-stale-indicator')).toHaveTextContent(
      'exibindo a análise anterior',
    );
    expect(screen.getByText(/Follow-up rápido venceu/)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('erro sem análise anterior vira alert com retry', async () => {
    apiGet.mockResolvedValue({ success: true, data: null });
    apiPost.mockRejectedValueOnce(new Error('LLM indisponível'));
    render(React.createElement(WinLossAnalysis));
    fireEvent.click(await screen.findByRole('button', { name: /Gerar Análise Agora/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Falha ao gerar análise');
  });
});
