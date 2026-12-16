import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const apiGet = vi.fn();

vi.mock('@/lib/api.js', () => ({
  api: { get: (...args: unknown[]) => apiGet(...args), post: vi.fn() },
}));
vi.mock('@/lib/toast.js', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import { Timeline } from '@/features/activities/components/Timeline.js';
import { CohortAnalysis } from '@/features/analytics/components/CohortAnalysis.js';
import { AIPendingActions } from '@/features/intelligence/components/AIPendingActions.js';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
beforeEach(() => {
  apiGet.mockReset();
});

describe('CohortAnalysis — estados canônicos', () => {
  it('erro de carga vira role=alert com retry, não texto solto', async () => {
    apiGet.mockRejectedValueOnce(new Error('boom'));
    render(React.createElement(CohortAnalysis));
    expect(await screen.findByRole('alert')).toHaveTextContent('Erro ao carregar dados de cohort');
    apiGet.mockResolvedValueOnce({ cohorts: [] });
    fireEvent.click(screen.getByRole('button', { name: /Tentar novamente/ }));
    expect(await screen.findByText('Nenhum dado de cohort disponível')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Nenhum dado de cohort disponível');
  });

  it('loading inicial é anunciado (role=status + aria-busy)', () => {
    apiGet.mockReturnValue(new Promise(() => {}));
    render(React.createElement(CohortAnalysis));
    const status = screen.getByRole('status');
    expect(status).toHaveAttribute('aria-busy', 'true');
    expect(status).toHaveTextContent('Carregando cohort');
  });
});

describe('AIPendingActions — erro não mascara como vazio', () => {
  it('falha na busca mostra erro com retry, nunca "Nenhuma ação pendente"', async () => {
    apiGet.mockRejectedValue(new Error('offline'));
    render(React.createElement(AIPendingActions));
    expect(await screen.findByRole('alert')).toHaveTextContent('Erro ao carregar ações da IA');
    expect(screen.queryByText('Nenhuma ação pendente')).not.toBeInTheDocument();
  });

  it('lista vazia confirmada mostra o estado vazio canônico', async () => {
    apiGet.mockImplementation((url: string) =>
      Promise.resolve(url.endsWith('/pending') ? [] : { actions: [] }),
    );
    render(React.createElement(AIPendingActions));
    expect(await screen.findByText('Nenhuma ação pendente')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Nenhuma ação pendente');
  });
});

describe('Timeline (activities) — erro não mascara como vazio', () => {
  it('HTTP de erro mostra role=alert com retry', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: false, status: 500, json: async () => ({}) }),
    );
    render(React.createElement(Timeline, { leadId: 'lead-1' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Erro ao carregar a timeline');
    expect(screen.queryByText('Nenhum evento registrado')).not.toBeInTheDocument();
  });

  it('timeline vazia confirmada mostra estado vazio; retry após erro recupera', async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue({ ok: true, status: 200, json: async () => ({ timeline: [] }) });
    vi.stubGlobal('fetch', fetchMock);
    render(React.createElement(Timeline, { leadId: 'lead-1' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Tentar novamente/ }));
    await waitFor(() =>
      expect(screen.getByText('Nenhum evento registrado')).toBeInTheDocument(),
    );
  });
});
