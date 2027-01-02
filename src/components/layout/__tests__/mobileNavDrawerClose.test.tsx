// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MobileNavDrawer } from '../MobileNavDrawer.js';

/**
 * Regressão 86 ALANA (UI/gestos mobile): o comentário do backdrop prometia
 * fechar "pelo botão de fechar dentro do diálogo", mas o painel mobile não
 * tinha botão fechar — toque só fechava pelo backdrop e teclado só por
 * Escape. Estes testes fixam o botão explícito com alvo de 44px (h-11/w-11),
 * o fechamento por clique/Escape e o overscroll-contain do diálogo.
 */

vi.mock('../Sidebar.js', () => ({
  Sidebar: () => (
    <nav aria-label="Navegação — teste">
      <button type="button">Destino</button>
    </nav>
  ),
}));

afterEach(() => {
  cleanup();
});

describe('MobileNavDrawer — botão fechar explícito', () => {
  it('expõe botão fechar com alvo de 44px dentro do diálogo', () => {
    render(<MobileNavDrawer isOpen onClose={vi.fn()} activeTab="dashboard" />);
    const close = screen.getByRole('button', { name: 'Fechar menu de navegação' });
    expect(close).toHaveClass('h-11');
    expect(close).toHaveClass('w-11');
    expect(screen.getByRole('dialog', { name: 'Navegação móvel' })).toContainElement(close);
  });

  it('clique no botão fechar chama onClose uma vez', () => {
    const onClose = vi.fn();
    render(<MobileNavDrawer isOpen onClose={onClose} activeTab="dashboard" />);
    fireEvent.click(screen.getByTestId('mobile-nav-close'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('Escape continua fechando e o diálogo contém overscroll', () => {
    const onClose = vi.fn();
    render(<MobileNavDrawer isOpen onClose={onClose} activeTab="dashboard" />);
    expect(screen.getByRole('dialog', { name: 'Navegação móvel' })).toHaveClass(
      'overscroll-contain',
    );
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('fechado não renderiza diálogo nem botão', () => {
    render(<MobileNavDrawer isOpen={false} onClose={vi.fn()} activeTab="dashboard" />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByTestId('mobile-nav-close')).not.toBeInTheDocument();
  });
});
