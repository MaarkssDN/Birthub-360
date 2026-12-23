import { act, cleanup, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { toast } from '../../../lib/toast.js';
import { Toaster } from '../Toaster.js';

afterEach(() => {
  cleanup();
});

describe('Toaster aria-live (Ema 32, 2026-12-18)', () => {
  it('mantém região live persistente mesmo sem toasts (não retorna null)', () => {
    render(React.createElement(Toaster));
    const region = screen.getByRole('status');
    expect(region).toHaveAttribute('aria-live', 'polite');
    expect(region).toBeEmptyDOMElement();
  });

  it('anuncia sucesso polite e erro assertive dentro da região persistente', () => {
    render(React.createElement(Toaster));
    act(() => {
      toast.success('Salvo');
    });
    expect(screen.getByText('Salvo')).toBeInTheDocument();
    act(() => {
      toast.error('Falhou');
    });
    const alert = screen.getByRole('alert');
    expect(alert).toHaveAttribute('aria-live', 'assertive');
    expect(alert).toHaveTextContent('Falhou');
  });
});
