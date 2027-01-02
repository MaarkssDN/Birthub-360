import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OperationalStateContainer } from '../OperationalStateContainer.js';

afterEach(() => {
  cleanup();
});

const child = React.createElement('div', null, 'conteúdo pronto');

describe('OperationalStateContainer — semântica convergente com feedback/*', () => {
  it('loading anuncia via role=status + aria-live + aria-busy, skeleton decorativo', () => {
    render(
      React.createElement(
        OperationalStateContainer,
        {
          state: 'loading',
          loadingLabel: 'Carregando leads…',
        },
        child,
      ),
    );
    const status = screen.getByRole('status');
    expect(status).toHaveAttribute('aria-live', 'polite');
    expect(status).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByText('Carregando leads…')).toHaveClass('sr-only');
    expect(
      screen.getByTestId('operational-loading-skeleton').closest('[aria-hidden="true"]'),
    ).not.toBeNull();
    expect(screen.queryByText('conteúdo pronto')).toBeNull();
  });

  it('empty usa role=status (informativo, não alert) via EmptyState', () => {
    render(
      React.createElement(
        OperationalStateContainer,
        {
          state: 'empty',
          empty: { title: 'Nenhum registro', description: 'Ajuste os filtros.' },
        },
        child,
      ),
    );
    expect(screen.getByRole('status')).toHaveTextContent('Nenhum registro');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('error usa role=alert e retry dispara onRetry', () => {
    const onRetry = vi.fn();
    render(
      React.createElement(
        OperationalStateContainer,
        {
          state: 'error',
          error: { title: 'Falha ao carregar', message: 'Serviço indisponível.', onRetry },
        },
        child,
      ),
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Falha ao carregar');
    fireEvent.click(screen.getByRole('button', { name: /tentar novamente/i }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('stale mantém conteúdo visível, avisa via role=status e refresh dispara', () => {
    const onRefresh = vi.fn();
    render(
      React.createElement(
        OperationalStateContainer,
        {
          state: 'stale',
          stale: { lastUpdated: '10:30', onRefresh, isRefreshing: false },
        },
        child,
      ),
    );
    expect(screen.getByRole('status')).toHaveTextContent(/última sincronização: 10:30/i);
    expect(screen.getByText('conteúdo pronto')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /reconectar/i }));
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it('stale refreshing desabilita o botão e marca aria-busy', () => {
    render(
      React.createElement(
        OperationalStateContainer,
        {
          state: 'stale',
          stale: { onRefresh: vi.fn(), isRefreshing: true },
        },
        child,
      ),
    );
    const button = screen.getByRole('button', { name: /reconectando/i });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('aria-busy', 'true');
  });

  it('ready renderiza só o conteúdo, sem status/alert', () => {
    render(React.createElement(OperationalStateContainer, { state: 'ready' }, child));
    expect(screen.getByText('conteúdo pronto')).toBeInTheDocument();
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
