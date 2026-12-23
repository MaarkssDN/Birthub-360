import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CohortAnalysis } from '@/features/analytics/components/CohortAnalysis';

const mockGet = vi.fn();
vi.mock('@/lib/api', () => ({
  api: { get: (...args: unknown[]) => mockGet(...args) },
}));
vi.mock('@/lib/toast', () => ({
  toast: { error: vi.fn(), success: vi.fn() },
}));

const ROWS = [{ month: '2026-11', total: 10, won30d: 3, won60d: 5 }];

beforeEach(() => {
  vi.clearAllMocks();
});
afterEach(() => cleanup());

describe('CohortAnalysis — estados de erro/stale', () => {
  it('erro sem dado mostra alerta com retry que recarrega', async () => {
    mockGet
      .mockRejectedValueOnce(new Error('down'))
      .mockResolvedValue({ cohorts: ROWS });

    render(<CohortAnalysis />);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Erro ao carregar dados de cohort.',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));

    expect(await screen.findByText('2026-11')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('erro no refetch mantém a tabela visível com banner de desatualizado', async () => {
    mockGet
      .mockResolvedValueOnce({ cohorts: ROWS })
      .mockRejectedValueOnce(new Error('down'));

    render(<CohortAnalysis />);
    expect(await screen.findByText('2026-11')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Atualizar' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Exibindo os dados anteriores.',
    );
    expect(screen.getByText('2026-11')).toBeInTheDocument();
  });

  it('vazio confirmado não é confundido com erro', async () => {
    mockGet.mockResolvedValue({ cohorts: [] });

    render(<CohortAnalysis />);

    expect(
      await screen.findByText('Nenhum dado de cohort disponível.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
