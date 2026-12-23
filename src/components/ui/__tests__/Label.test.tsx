import { cleanup, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { Label } from '../Label.js';

afterEach(() => {
  cleanup();
});

describe('Label required/optional/disabled (id4344)', () => {
  it('required: asterisco decorativo aria-hidden + "(obrigatório)" sr-only no nome', () => {
    const { container } = render(
      React.createElement(
        React.Fragment,
        null,
        React.createElement(Label, { htmlFor: 'nome', required: true }, 'Nome'),
        React.createElement('input', { id: 'nome' }),
      ),
    );
    const input = screen.getByLabelText(/Nome/);
    expect(input.id).toBe('nome');
    const label = container.querySelector('label');
    expect(label?.textContent).toContain('(obrigatório)');
    const asterisk = [...(label?.querySelectorAll('span') ?? [])].find(
      (s) => s.textContent?.trim() === '*',
    );
    expect(asterisk).toHaveAttribute('aria-hidden', 'true');
    expect(label?.querySelector('.sr-only')?.textContent).toContain('obrigatório');
  });

  it('optional: sufixo "(opcional)" visível; required prevalece sobre optional', () => {
    const { container, rerender } = render(
      React.createElement(Label, { htmlFor: 'obs', optional: true }, 'Observações'),
    );
    expect(container.querySelector('label')?.textContent).toContain('(opcional)');
    rerender(
      React.createElement(Label, { htmlFor: 'obs', optional: true, required: true }, 'Observações'),
    );
    expect(container.querySelector('label')?.textContent).not.toContain('(opcional)');
    expect(container.querySelector('label')?.textContent).toContain('(obrigatório)');
  });

  it('disabled: data-disabled + aria-disabled + esmaecido; sem disabled, nada disso', () => {
    const { container, rerender } = render(
      React.createElement(Label, { htmlFor: 'campo', disabled: true }, 'Campo'),
    );
    const label = container.querySelector('label');
    expect(label).toHaveAttribute('data-disabled', 'true');
    expect(label).toHaveAttribute('aria-disabled', 'true');
    expect(label?.className).toContain('opacity-50');
    expect(label?.className).toContain('peer-disabled:opacity-50');
    rerender(React.createElement(Label, { htmlFor: 'campo' }, 'Campo'));
    expect(container.querySelector('label')).not.toHaveAttribute('data-disabled');
    expect(container.querySelector('label')?.className.split(' ')).not.toContain('opacity-50');
  });

  it('sem required/optional, children intactos e htmlFor repassado', () => {
    render(
      React.createElement(
        React.Fragment,
        null,
        React.createElement(Label, { htmlFor: 'email' }, 'E-mail'),
        React.createElement('input', { id: 'email' }),
      ),
    );
    expect(screen.getByLabelText('E-mail').id).toBe('email');
  });
});
