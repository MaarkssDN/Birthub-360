// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MobileNavDrawer } from '../MobileNavDrawer.js';

// Sidebar real puxa o shell inteiro; aqui só importam os focáveis do diálogo.
vi.mock('../Sidebar.js', () => ({
  Sidebar: () => (
    <nav>
      <button type="button">Fechar menu</button>
      <a href="/app/dashboard">Dashboard</a>
      <button type="button">Último item</button>
    </nav>
  ),
}));

afterEach(cleanup);

function renderWithTrigger(isOpen: boolean, onClose = vi.fn()) {
  return render(
    <>
      <button type="button">Abrir menu de navegação</button>
      <MobileNavDrawer isOpen={isOpen} onClose={onClose} activeTab="dashboard" />
    </>,
  );
}

describe('MobileNavDrawer — foco inicial, trap, retorno e dialog (id3878)', () => {
  it('declara role=dialog aria-modal nomeado e backdrop não focável', () => {
    renderWithTrigger(true);
    const dialog = screen.getByRole('dialog', { name: 'Navegação móvel' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    const backdrop = screen.getByTestId('mobile-nav-backdrop');
    expect(backdrop.tagName).toBe('DIV');
    expect(backdrop).toHaveAttribute('aria-hidden', 'true');
  });

  it('foco inicial entra no primeiro focável e fechar devolve ao disparador', async () => {
    const { rerender } = renderWithTrigger(false);
    const trigger = screen.getByRole('button', { name: 'Abrir menu de navegação' });
    trigger.focus();
    rerender(
      <>
        <button type="button">Abrir menu de navegação</button>
        <MobileNavDrawer isOpen onClose={vi.fn()} activeTab="dashboard" />
      </>,
    );
    // foco inicial via requestAnimationFrame
    await vi.waitFor(() =>
      expect(screen.getByRole('button', { name: 'Fechar menu' })).toHaveFocus(),
    );
    rerender(
      <>
        <button type="button">Abrir menu de navegação</button>
        <MobileNavDrawer isOpen={false} onClose={vi.fn()} activeTab="dashboard" />
      </>,
    );
    expect(screen.getByRole('button', { name: 'Abrir menu de navegação' })).toHaveFocus();
  });

  it('Tab no último volta ao primeiro, Shift+Tab no primeiro vai ao último e foco fora é recapturado', async () => {
    renderWithTrigger(true);
    const first = screen.getByRole('button', { name: 'Fechar menu' });
    const last = screen.getByRole('button', { name: 'Último item' });
    await vi.waitFor(() => expect(first).toHaveFocus());

    last.focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(first).toHaveFocus();

    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(last).toHaveFocus();

    // foco escapou do diálogo (ex.: clique fora): Tab recaptura, não anda atrás
    screen.getByRole('button', { name: 'Abrir menu de navegação' }).focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(first).toHaveFocus();
  });

  it('Escape e clique no backdrop chamam onClose', () => {
    const onClose = vi.fn();
    renderWithTrigger(true, onClose);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('mobile-nav-backdrop'));
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
