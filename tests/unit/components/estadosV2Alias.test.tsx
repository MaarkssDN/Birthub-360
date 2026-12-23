import { cleanup, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import {
  EmptyState,
  ErrorState,
  LoadingState,
  StaleDataIndicator,
} from '@/components/feedback/index.js';
import {
  EmptyStateV2,
  ErrorStateV2,
  LoadingStateV2,
  StaleDataIndicatorV2,
} from '@/components/states/v2/index.js';

afterEach(() => {
  cleanup();
});

describe('states/v2 — alias depreciado do canônico feedback', () => {
  it('aliases são o próprio componente canônico (sem implementação paralela)', () => {
    expect(EmptyStateV2).toBe(EmptyState);
    expect(ErrorStateV2).toBe(ErrorState);
    expect(LoadingStateV2).toBe(LoadingState);
    expect(StaleDataIndicatorV2).toBe(StaleDataIndicator);
  });

  it('semântica preservada: empty/stale status, error alert, loading busy', () => {
    render(
      React.createElement(
        'div',
        null,
        React.createElement(EmptyStateV2, { title: 'Vazio', description: 'Nada aqui.' }),
        React.createElement(ErrorStateV2, { title: 'Falhou', onRetry: () => {} }),
        React.createElement(LoadingStateV2, { label: 'Carregando…' }),
        React.createElement(StaleDataIndicatorV2, { onRefresh: () => {} }),
      ),
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Falhou');
    const statuses = screen.getAllByRole('status');
    expect(statuses).toHaveLength(3);
    expect(screen.getByTestId('feedback-loading-state')).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByTestId('canonical-empty-state')).toHaveTextContent('Vazio');
    expect(screen.getByTestId('feedback-stale-indicator')).toBeInTheDocument();
  });
});
