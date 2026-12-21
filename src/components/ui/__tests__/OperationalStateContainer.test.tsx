import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OperationalStateContainer } from '../OperationalStateContainer.js';

afterEach(() => {
  cleanup();
});

describe('OperationalStateContainer (delegação aos estados canônicos feedback)', () => {
  it('loading anuncia via role=status + aria-busy e mantém o skeleton default', () => {
    render(<OperationalStateContainer state="loading">conteúdo</OperationalStateContainer>);
    const status = screen.getByRole('status');
    expect(status).toHaveAttribute('aria-live', 'polite');
    expect(status).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByTestId('operational-loading-skeleton')).toBeInTheDocument();
    expect(screen.queryByText('conteúdo')).not.toBeInTheDocument();
  });

  it('empty usa o EmptyState canônico com role=status e ação', () => {
    const onAction = vi.fn();
    render(
      <OperationalStateContainer
        state="empty"
        empty={{
          title: 'Sem registros',
          description: 'Nada por aqui ainda.',
          actionLabel: 'Adicionar',
          onAction,
        }}
      >
        conteúdo
      </OperationalStateContainer>,
    );
    expect(screen.getByTestId('canonical-empty-state')).toHaveAttribute('role', 'status');
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar' }));
    expect(onAction).toHaveBeenCalledTimes(1);
  });

  it('error usa o ErrorState canônico com role=alert e retry', () => {
    const onRetry = vi.fn();
    render(
      <OperationalStateContainer state="error" error={{ onRetry }}>
        conteúdo
      </OperationalStateContainer>,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Falha de comunicação operacional');
    fireEvent.click(screen.getByRole('button', { name: /tentar novamente/i }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('stale mostra o indicador canônico e mantém o conteúdo visível', () => {
    render(
      <OperationalStateContainer state="stale" stale={{ lastUpdated: '12/12/2026 10:00' }}>
        conteúdo atual
      </OperationalStateContainer>,
    );
    expect(screen.getByTestId('feedback-stale-indicator')).toHaveAttribute('role', 'status');
    expect(screen.getByText(/Última sincronização: 12\/12\/2026 10:00/)).toBeInTheDocument();
    expect(screen.getByText('conteúdo atual')).toBeInTheDocument();
  });

  it('ready renderiza só o conteúdo, sem indicador de estado', () => {
    render(<OperationalStateContainer state="ready">conteúdo atual</OperationalStateContainer>);
    expect(screen.getByText('conteúdo atual')).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
