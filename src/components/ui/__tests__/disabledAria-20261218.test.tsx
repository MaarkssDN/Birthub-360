import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Button } from '../Button.js';
import { Button as ButtonV2 } from '../v2/Button.js';

afterEach(() => {
  cleanup();
});

describe('Button asChild disabled em filho não-button (Célia 33)', () => {
  it('v1: <a> recebe aria-disabled sem atributo disabled e clique é bloqueado', () => {
    const onClick = vi.fn();
    render(
      React.createElement(
        Button,
        { asChild: true, disabled: true, onClick },
        React.createElement('a', { href: '/destino' }, 'Ir'),
      ),
    );
    const link = screen.getByRole('link', { name: 'Ir' });
    expect(link).toHaveAttribute('aria-disabled', 'true');
    expect(link).not.toHaveAttribute('disabled');
    fireEvent.click(link);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('v1: <span> com loading recebe aria-disabled', () => {
    render(
      React.createElement(
        Button,
        { asChild: true, loading: true },
        React.createElement('span', null, 'Aguarde'),
      ),
    );
    expect(screen.getByText('Aguarde')).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByText('Aguarde')).not.toHaveAttribute('disabled');
  });

  it('v1: filho <button> nativo mantém atributo disabled', () => {
    render(
      React.createElement(
        Button,
        { asChild: true, disabled: true },
        React.createElement('button', { type: 'button' }, 'Salvar'),
      ),
    );
    expect(screen.getByRole('button', { name: 'Salvar' })).toBeDisabled();
  });

  it('v2: <div> recebe aria-disabled sem atributo disabled e clique é bloqueado', () => {
    const onClick = vi.fn();
    render(
      React.createElement(
        ButtonV2,
        { asChild: true, disabled: true, onClick },
        React.createElement('div', null, 'Ação'),
      ),
    );
    const el = screen.getByText('Ação');
    expect(el).toHaveAttribute('aria-disabled', 'true');
    expect(el).not.toHaveAttribute('disabled');
    fireEvent.click(el);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('v2: sem disabled, clique do consumidor passa normalmente', () => {
    const onClick = vi.fn();
    render(
      React.createElement(
        ButtonV2,
        { asChild: true, onClick },
        React.createElement('a', { href: '/ok' }, 'Abrir'),
      ),
    );
    const link = screen.getByRole('link', { name: 'Abrir' });
    expect(link).not.toHaveAttribute('aria-disabled');
    fireEvent.click(link);
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});
