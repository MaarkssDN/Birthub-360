import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { FloatingNavbar } from '../FloatingNavbar.js';
import { Pagination } from '../Pagination.js';

describe('NavLandmarks', () => {
  it('FloatingNavbar nomeia a navegação e liga o menu móvel ao botão', () => {
    render(<FloatingNavbar />);
    expect(screen.getByRole('navigation', { name: 'Principal' })).toBeTruthy();
    const toggle = screen.getByRole('button', { name: 'Abrir menu' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(toggle);
    const mobile = screen.getByRole('navigation', { name: 'Principal (móvel)' });
    expect(screen.getByRole('button', { name: 'Fechar menu' }).getAttribute('aria-controls')).toBe(
      mobile.id,
    );
  });

  it('Pagination aceita nome próprio p/ distinguir paginações na mesma tela', () => {
    render(
      <Pagination
        page={2}
        totalPages={5}
        onPageChange={() => {}}
        ariaLabel="Paginação de contatos"
      />,
    );
    expect(screen.getByRole('navigation', { name: 'Paginação de contatos' })).toBeTruthy();
  });
});
