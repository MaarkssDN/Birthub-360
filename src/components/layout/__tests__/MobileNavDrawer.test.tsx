import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MobileNavDrawer } from '../MobileNavDrawer.js';

vi.mock('../Sidebar.js', () => ({
  Sidebar: () =>
    React.createElement(
      'nav',
      null,
      React.createElement('button', { type: 'button' }, 'Primeiro'),
      React.createElement('button', { type: 'button' }, 'Último'),
    ),
}));

afterEach(() => {
  cleanup();
  document.body.style.overflow = '';
});

describe('MobileNavDrawer — diálogo modal', () => {
  it('fechado não renderiza; aberto é dialog aria-modal e foca o primeiro item', () => {
    const { rerender } = render(
      React.createElement(MobileNavDrawer, { isOpen: false, onClose: () => {} }),
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    rerender(React.createElement(MobileNavDrawer, { isOpen: true, onClose: () => {} }));
    const dialog = screen.getByRole('dialog', { name: 'Navegação móvel' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(screen.getByText('Primeiro')).toHaveFocus();
    expect(document.body.style.overflow).toBe('hidden');
  });

  it('Tab no último circula para o primeiro e Shift+Tab no primeiro para o último', () => {
    render(React.createElement(MobileNavDrawer, { isOpen: true, onClose: () => {} }));
    const first = screen.getByText('Primeiro');
    const last = screen.getByText('Último');

    last.focus();
    fireEvent.keyDown(window, { key: 'Tab' });
    expect(first).toHaveFocus();

    fireEvent.keyDown(window, { key: 'Tab', shiftKey: true });
    expect(last).toHaveFocus();
  });

  it('Escape fecha, scroll destrava e foco volta para quem abriu', () => {
    const opener = document.createElement('button');
    opener.textContent = 'Abrir menu';
    document.body.appendChild(opener);
    opener.focus();

    const onClose = vi.fn();
    const { rerender } = render(
      React.createElement(MobileNavDrawer, { isOpen: true, onClose }),
    );
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);

    rerender(React.createElement(MobileNavDrawer, { isOpen: false, onClose }));
    expect(document.body.style.overflow).toBe('');
    expect(opener).toHaveFocus();
    opener.remove();
  });
});
