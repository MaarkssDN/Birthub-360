import { cleanup, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { Card, CardTitle } from '../Card.js';
import { CardTitle as CardTitleV2 } from '../v2/Card.js';

afterEach(() => {
  cleanup();
});

describe('Card / CardTitle (acessibilidade)', () => {
  it('CardTitle renderiza h3 por padrão e respeita a prop as (h2–h6)', () => {
    render(
      React.createElement(
        React.Fragment,
        null,
        React.createElement(CardTitle, null, 'Padrão'),
        React.createElement(CardTitle, { as: 'h2' }, 'Seção'),
        React.createElement(CardTitle, { as: 'h4' }, 'Subseção'),
        React.createElement(CardTitleV2, { as: 'h5' }, 'V2'),
      ),
    );

    expect(screen.getByRole('heading', { level: 3, name: 'Padrão' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Seção' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 4, name: 'Subseção' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 5, name: 'V2' })).toBeInTheDocument();
  });

  it('Card isLoading expõe aria-busy e status sr-only de carregamento', () => {
    const { container } = render(
      React.createElement(Card, { isLoading: true }, 'Conteúdo'),
    );

    expect(container.firstElementChild).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByRole('status')).toHaveTextContent('Carregando…');
    expect(screen.getByRole('status')).toHaveClass('sr-only');
  });

  it('Card sem isLoading não anuncia carregamento e preserva aria-busy do chamador', () => {
    const { container, rerender } = render(React.createElement(Card, null, 'Pronto'));

    expect(container.firstElementChild).not.toHaveAttribute('aria-busy');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();

    rerender(React.createElement(Card, { 'aria-busy': false }, 'Pronto'));
    expect(container.firstElementChild).toHaveAttribute('aria-busy', 'false');
  });
});
