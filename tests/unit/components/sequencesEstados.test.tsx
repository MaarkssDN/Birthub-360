import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const sequences = vi.fn();

vi.mock('@/features/cadence/cadence.api.js', () => ({
  cadenceApi: {
    sequences: (...args: unknown[]) => sequences(...args),
    deactivateSequence: vi.fn(),
    seedDefaultPlaybooks: vi.fn(),
  },
}));

import { SequencesSection } from '@/features/cadence/components/hub/SequencesSection.js';

afterEach(() => {
  cleanup();
});
beforeEach(() => {
  sequences.mockReset();
});

describe('SequencesSection — estados canônicos', () => {
  it('erro sem dados vira alert com retry para vazio confirmado', async () => {
    sequences.mockRejectedValueOnce(new Error('api fora'));
    render(React.createElement(SequencesSection, { canManage: true }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Erro ao carregar sequências');
    expect(screen.queryByText('Nenhuma sequência ativa')).not.toBeInTheDocument();
    sequences.mockResolvedValueOnce([]);
    fireEvent.click(screen.getByRole('button', { name: /Tentar novamente/ }));
    expect(await screen.findByTestId('canonical-empty-state')).toHaveTextContent(
      'Nenhuma sequência ativa',
    );
  });

  it('falha ao atualizar mantém tabela com banner stale', async () => {
    sequences.mockResolvedValueOnce([
      { id: 's1', name: 'Outbound', description: null, touches: [{}], createdAt: '2026-12-01' },
    ]);
    render(React.createElement(SequencesSection, { canManage: false }));
    expect(await screen.findByText('Outbound')).toBeInTheDocument();
    sequences.mockRejectedValueOnce(new Error('api fora'));
    fireEvent.click(screen.getByRole('button', { name: /Atualizar sequências/ }));
    expect(await screen.findByTestId('feedback-stale-indicator')).toBeInTheDocument();
    expect(screen.getByText('Outbound')).toBeInTheDocument();
  });
});
