import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const runs = vi.fn();

vi.mock('@/features/cadence/cadence.api.js', () => ({
  cadenceApi: { runs: (...args: unknown[]) => runs(...args) },
}));
vi.mock('@/features/cadence/components/hub/CadenceRunRow.js', () => ({
  CadenceRunRow: ({ run }: { run: { id: string } }) =>
    React.createElement('tr', null, React.createElement('td', null, run.id)),
}));
vi.mock('@/features/cadence/components/hub/ScheduleMeetingDialog.js', () => ({
  ScheduleMeetingDialog: () => null,
}));

import { CadenceRunsSection } from '@/features/cadence/components/hub/CadenceRunsSection.js';

afterEach(() => {
  cleanup();
});
beforeEach(() => {
  runs.mockReset();
});

describe('CadenceRunsSection — estados canônicos', () => {
  it('erro sem dados vira alert com retry para vazio de filtro confirmado', async () => {
    runs.mockRejectedValueOnce(new Error('api fora'));
    render(React.createElement(CadenceRunsSection));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Erro ao carregar execuções de cadência',
    );
    runs.mockResolvedValueOnce([]);
    fireEvent.click(screen.getByRole('button', { name: /Tentar novamente/ }));
    expect(await screen.findByTestId('canonical-empty-state')).toHaveTextContent(
      'Nenhuma execução para este filtro',
    );
  });

  it('falha ao atualizar mantém execuções com banner stale', async () => {
    runs.mockResolvedValueOnce([{ id: 'run-1' }]);
    render(React.createElement(CadenceRunsSection));
    expect(await screen.findByText('run-1')).toBeInTheDocument();
    runs.mockRejectedValueOnce(new Error('api fora'));
    fireEvent.click(screen.getByRole('button', { name: /Atualizar execuções/ }));
    expect(await screen.findByTestId('feedback-stale-indicator')).toBeInTheDocument();
    expect(screen.getByText('run-1')).toBeInTheDocument();
  });
});
