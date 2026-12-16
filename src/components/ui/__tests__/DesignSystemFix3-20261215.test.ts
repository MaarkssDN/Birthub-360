import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Alert } from '../Alert.js';
import { CopyButton } from '../CopyButton.js';
import { Select } from '../Select.js';
import { Textarea } from '../Textarea.js';
import { QuickThemeToggle, ThemeSwitcher } from '../ThemeSwitcher.js';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Alert — urgência por severidade (FIX-DESIGN-SYSTEM-3-20261215)', () => {
  it('error/warning usam role=alert; success/info usam role=status', () => {
    const { rerender } = render(
      React.createElement(Alert, { severity: 'error', title: 'Falhou' }, 'Detalhe'),
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Falhou');
    rerender(React.createElement(Alert, { severity: 'warning' }, 'Atenção'));
    expect(screen.getByRole('alert')).toBeInTheDocument();
    rerender(React.createElement(Alert, { severity: 'success' }, 'Salvo'));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent('Salvo');
    rerender(React.createElement(Alert, { severity: 'info' }, 'Nota'));
    expect(screen.getByRole('status')).toHaveTextContent('Nota');
  });

  it('título não polui o outline de headings', () => {
    render(React.createElement(Alert, { severity: 'info', title: 'Aviso' }, 'Corpo'));
    expect(screen.queryByRole('heading', { name: 'Aviso' })).toBeNull();
    expect(screen.getByText('Aviso')).toBeInTheDocument();
  });
});

describe('Select/Textarea — estado de erro (paridade Input)', () => {
  it('Select com error expõe aria-invalid e borda danger', () => {
    render(
      React.createElement(
        Select,
        { error: true, 'aria-label': 'Plano' },
        React.createElement('option', { value: 'a' }, 'A'),
      ),
    );
    const select = screen.getByRole('combobox', { name: 'Plano' });
    expect(select).toHaveAttribute('aria-invalid', 'true');
    expect(select.className).toContain('border-danger');
  });

  it('Textarea com error expõe aria-invalid; sem error, não expõe', () => {
    const { rerender } = render(
      React.createElement(Textarea, { error: true, 'aria-label': 'Obs' }),
    );
    expect(screen.getByRole('textbox', { name: 'Obs' })).toHaveAttribute('aria-invalid', 'true');
    rerender(React.createElement(Textarea, { 'aria-label': 'Obs' }));
    expect(screen.getByRole('textbox', { name: 'Obs' })).not.toHaveAttribute('aria-invalid');
  });
});

describe('CopyButton — confirmação anunciada', () => {
  it('após copiar, live region anuncia o copiedLabel', async () => {
    Object.assign(navigator, {
      clipboard: { writeText: vi.fn().mockResolvedValue(undefined) },
    });
    render(React.createElement(CopyButton, { value: 'abc', label: 'Copiar código' }));
    fireEvent.click(screen.getByRole('button', { name: 'Copiar código' }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Copiado!'));
  });
});

describe('ThemeSwitcher — estado e nome acessível', () => {
  it('botões de estilo expõem aria-pressed e nome mesmo sem label visível', () => {
    render(
      React.createElement(ThemeSwitcher, { currentStyle: 'classic', onStyleChange: () => {} }),
    );
    const group = screen.getByRole('group', { name: 'Estilo visual' });
    expect(group).toBeInTheDocument();
    const pressed = screen
      .getAllByRole('button')
      .filter((b) => b.getAttribute('aria-pressed') === 'true');
    expect(pressed).toHaveLength(1);
    for (const button of screen.getAllByRole('button')) {
      expect(button).toHaveAccessibleName();
    }
  });

  it('QuickThemeToggle tem nome acessível (não só title)', () => {
    render(
      React.createElement(QuickThemeToggle, { currentStyle: 'neon', onStyleChange: () => {} }),
    );
    expect(screen.getByRole('button', { name: /Mudar estilo/ })).toBeInTheDocument();
  });
});
