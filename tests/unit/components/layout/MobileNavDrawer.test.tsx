/**
 * M-3 (auditoria M03 do PR #832): o drawer móvel declara aria-modal, então
 * precisa conter o foco — foco inicial dentro do diálogo, Tab/Shift+Tab
 * cíclicos, backdrop fora da tabulação e retorno do foco ao abrir/fechar.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, cleanup, fireEvent, act } from '@testing-library/react';

afterEach(cleanup);

vi.mock('../../../../src/components/layout/Sidebar.js', () => ({
  Sidebar: () => (
    <div>
      <button type="button">Fechar menu</button>
      <button type="button">Pipeline</button>
      <button type="button">Contatos</button>
    </div>
  ),
}));

import { MobileNavDrawer } from '../../../../src/components/layout/MobileNavDrawer.js';

function renderDrawer(onClose = vi.fn()) {
  const utils = render(
    <>
      <button type="button">Abrir menu</button>
      <MobileNavDrawer isOpen onClose={onClose} activeTab="crm" />
    </>,
  );
  return { onClose, ...utils };
}

describe('MobileNavDrawer — foco contido (aria-modal)', () => {
  it('foco inicial vai para o primeiro elemento focável do diálogo', async () => {
    renderDrawer();
    const dialog = screen.getByRole('dialog', { name: 'Navegação móvel' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    await act(async () => {
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    expect(screen.getByRole('button', { name: 'Fechar menu de navegação' })).toHaveFocus();
  });

  it('Tab no último elemento volta ao primeiro; Shift+Tab no primeiro vai ao último', () => {
    renderDrawer();
    const first = screen.getByRole('button', { name: 'Fechar menu de navegação' });
    const last = screen.getByRole('button', { name: 'Contatos' });

    last.focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(first).toHaveFocus();

    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(last).toHaveFocus();
  });

  it('sem elemento focável, Tab mantém o foco no próprio diálogo', () => {
    const { container } = renderDrawer();
    const dialog = screen.getByRole('dialog', { name: 'Navegação móvel' });
    container
      .querySelectorAll<HTMLButtonElement>('aside button')
      .forEach((button) => button.setAttribute('disabled', ''));

    fireEvent.keyDown(document, { key: 'Tab' });
    expect(dialog).toHaveFocus();
  });

  it('backdrop não é tabulável nem exposto à tecnologia assistiva', () => {
    const { container } = renderDrawer();
    const backdrop = container.querySelector('button[aria-hidden="true"]');
    expect(backdrop).not.toBeNull();
    expect(backdrop).toHaveAttribute('tabindex', '-1');
  });

  it('fechar devolve o foco ao elemento que abriu e Escape fecha', () => {
    const onClose = vi.fn();
    const { rerender } = render(
      <>
        <button type="button">Abrir menu</button>
        <MobileNavDrawer isOpen={false} onClose={onClose} activeTab="crm" />
      </>,
    );
    const opener = screen.getByRole('button', { name: 'Abrir menu' });
    opener.focus();

    rerender(
      <>
        <button type="button">Abrir menu</button>
        <MobileNavDrawer isOpen onClose={onClose} activeTab="crm" />
      </>,
    );
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);

    rerender(
      <>
        <button type="button">Abrir menu</button>
        <MobileNavDrawer isOpen={false} onClose={onClose} activeTab="crm" />
      </>,
    );
    expect(screen.getByRole('button', { name: 'Abrir menu' })).toHaveFocus();
  });
});
