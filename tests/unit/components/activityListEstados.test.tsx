import { cleanup, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const useActivities = vi.fn();

vi.mock('@/hooks/useDatabase.js', () => ({
  useActivities: (...args: unknown[]) => useActivities(...args),
}));
vi.mock('@/contexts/AuthContext.js', () => ({
  useAuth: () => ({ currentUser: { name: 'Marcelo', role: 'ADMIN' } }),
}));

import { ActivityList } from '@/features/activities/components/ActivityList.js';

const base = {
  refetch: vi.fn(),
  createActivity: vi.fn(),
  updateActivity: vi.fn(),
  deleteActivity: vi.fn(),
};
const atividade = {
  id: 'a1',
  type: 'ligação',
  status: 'Pendente',
  date: '2026-12-20T12:00:00.000Z',
  owner: 'Marcelo',
  observations: 'Follow-up pós-demo',
};

afterEach(() => {
  cleanup();
});
beforeEach(() => {
  useActivities.mockReset();
});

function renderList() {
  return render(
    React.createElement(MemoryRouter, null, React.createElement(ActivityList)),
  );
}

describe('ActivityList — estados canônicos', () => {
  it('erro sem dados vira alert, não vazio', () => {
    useActivities.mockReturnValue({ ...base, activities: [], loading: false, error: 'api fora' });
    renderList();
    expect(screen.getByRole('alert')).toHaveTextContent('Erro ao carregar atividades');
    expect(screen.queryByText('Nenhuma atividade encontrada')).not.toBeInTheDocument();
  });

  it('erro com atividades mantém a grade com banner stale', () => {
    useActivities.mockReturnValue({
      ...base,
      activities: [atividade],
      loading: false,
      error: 'api fora',
    });
    renderList();
    expect(screen.getByTestId('feedback-stale-indicator')).toBeInTheDocument();
    expect(screen.getByText('Follow-up pós-demo')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('vazio confirmado é anunciado', () => {
    useActivities.mockReturnValue({ ...base, activities: [], loading: false, error: null });
    renderList();
    expect(screen.getByRole('status')).toHaveTextContent('Nenhuma atividade encontrada');
  });
});
