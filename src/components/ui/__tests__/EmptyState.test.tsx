import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EmptyState } from '../EmptyState.js';

afterEach(() => {
  cleanup();
});

describe('ui/EmptyState (adaptador do canônico feedback)', () => {
  it('renderiza o canônico com role=status e aria-live', () => {
    render(<EmptyState title="Sem registros" description="Nada por aqui ainda." />);
    const status = screen.getByTestId('canonical-empty-state');
    expect(status).toHaveAttribute('role', 'status');
    expect(status).toHaveAttribute('aria-live', 'polite');
    expect(screen.getByText('Sem registros')).toBeInTheDocument();
    expect(screen.getByText('Nada por aqui ainda.')).toBeInTheDocument();
  });

  it('props legadas de ação e ícone continuam funcionando', () => {
    const onAction = vi.fn();
    render(
      <EmptyState
        title="Vazio"
        description="Descrição"
        actionLabel="Adicionar"
        onAction={onAction}
        icon={<span data-testid="icone-legado" />}
      />,
    );
    expect(screen.getByTestId('icone-legado')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar' }));
    expect(onAction).toHaveBeenCalledTimes(1);
  });
});
