import { cleanup, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { Fab } from '../Fab.js';

afterEach(() => {
  cleanup();
});

describe('Fab só-ícone (nome acessível)', () => {
  it('sem label visível, o aria-label obrigatório nomeia o botão', () => {
    render(
      React.createElement(Fab, {
        'aria-label': 'Criar novo item',
        icon: React.createElement('span', { 'aria-hidden': true }, '+'),
      }),
    );
    expect(screen.getByRole('button', { name: 'Criar novo item' })).toBeInTheDocument();
  });

  it('com label visível, o texto nomeia o botão sem aria-label', () => {
    render(
      React.createElement(Fab, {
        label: 'Novo item',
        icon: React.createElement('span', { 'aria-hidden': true }, '+'),
      }),
    );
    expect(screen.getByRole('button', { name: 'Novo item' })).toBeInTheDocument();
  });
});
