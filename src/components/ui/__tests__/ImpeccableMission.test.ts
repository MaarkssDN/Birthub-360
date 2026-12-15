import { cleanup, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { Badge } from '../Badge.js';
import { Button } from '../Button.js';
import { Input } from '../Input.js';
import { OperationalStateContainer } from '../OperationalStateContainer.js';
import { Skeleton } from '../Skeleton.js';

afterEach(() => {
  cleanup();
});

// Regressões da missão Impeccable (Ondas 02–05): contraste AA, foco e
// semântica dos 4 estados operacionais do DESIGN.md.
describe('Missão Impeccable — design system', () => {
  it('Button success usa emerald-700/800 (AA com branco), sem brightness', () => {
    render(
      React.createElement(Button, { variant: 'success', magnetic: false }, 'Confirmar'),
    );
    const button = screen.getByRole('button', { name: 'Confirmar' });
    expect(button.className).toContain('bg-emerald-700');
    expect(button.className).toContain('hover:bg-emerald-800');
    expect(button.className).not.toContain('brightness');
  });

  it('Input usa borda de controle calibrada e disabled sem opacity', () => {
    render(
      React.createElement(Input, {
        'aria-label': 'Nome',
        disabled: true,
        placeholder: 'Nome',
      }),
    );
    const input = screen.getByLabelText('Nome');
    expect(input.className).toContain('border-[var(--border-input)]');
    expect(input.className).not.toContain('disabled:opacity-60');
    expect(input).toBeDisabled();
  });

  it('Badge semântico não depende só da cor de fundo e não finge foco', () => {
    render(React.createElement(Badge, { variant: 'success' }, 'Sincronizado'));
    const badge = screen.getByText('Sincronizado');
    expect(badge.className).toContain('--ok');
    expect(badge.className).not.toContain('focus-visible:ring');
  });

  it('Skeleton é decorativo para leitores de tela por padrão', () => {
    const { container } = render(React.createElement(Skeleton, { className: 'h-4' }));
    expect(container.firstElementChild).toHaveAttribute('aria-hidden', 'true');
  });

  it('OperationalStateContainer anuncia loading, erro e stale', () => {
    const { rerender } = render(
      React.createElement(
        OperationalStateContainer,
        { state: 'loading' },
        React.createElement('p', null, 'Dados'),
      ),
    );
    expect(screen.getByRole('status')).toHaveAttribute('aria-busy', 'true');

    rerender(
      React.createElement(
        OperationalStateContainer,
        { state: 'error', error: { message: 'Falha de rede', onRetry: () => {} } },
        React.createElement('p', null, 'Dados'),
      ),
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Falha de rede');

    rerender(
      React.createElement(
        OperationalStateContainer,
        { state: 'stale', stale: { lastUpdated: new Date('2026-12-11T12:00:00') } },
        React.createElement('p', null, 'Dados antigos'),
      ),
    );
    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(screen.getByText('Dados antigos')).toBeInTheDocument();
  });
});
