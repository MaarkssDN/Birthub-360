import { cleanup, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { Alert } from '../Alert.js';

afterEach(() => {
  cleanup();
});

describe('Alert (role por severidade + prefixo sr-only)', () => {
  it('error e warning usam role="alert" com prefixo de severidade sr-only', () => {
    const { rerender } = render(
      React.createElement(Alert, { severity: 'error', title: 'Falha' }, 'Não foi possível salvar'),
    );
    const error = screen.getByRole('alert');
    expect(error).toHaveTextContent('Erro:');
    expect(error).toHaveTextContent('Não foi possível salvar');
    expect(error.querySelector('.sr-only')).toHaveTextContent('Erro:');

    rerender(React.createElement(Alert, { severity: 'warning' }, 'Quota perto do limite'));
    const warning = screen.getByRole('alert');
    expect(warning.querySelector('.sr-only')).toHaveTextContent('Aviso:');
  });

  it('success, info e brand usam role="status" polite, sem interromper', () => {
    const cases = [
      ['success', 'Sucesso:'],
      ['info', 'Informação:'],
      ['brand', 'Informação:'],
    ] as const;

    for (const [severity, prefix] of cases) {
      const { unmount } = render(React.createElement(Alert, { severity }, 'Mensagem'));
      const status = screen.getByRole('status');
      expect(status).toHaveAttribute('aria-live', 'polite');
      expect(status.querySelector('.sr-only')).toHaveTextContent(prefix);
      expect(screen.queryByRole('alert')).toBeNull();
      unmount();
    }
  });

  it('padrão sem severity é info/status e role explícito do chamador vence', () => {
    const { rerender } = render(React.createElement(Alert, null, 'Aviso neutro'));
    expect(screen.getByRole('status')).toHaveAttribute('aria-live', 'polite');

    rerender(React.createElement(Alert, { severity: 'info', role: 'alert' }, 'Urgente manual'));
    const alert = screen.getByRole('alert');
    expect(alert).not.toHaveAttribute('aria-live', 'polite');
  });
});
