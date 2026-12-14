import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { FloatingNavbar } from '../FloatingNavbar.js';
import { Pagination } from '../Pagination.js';
import { TabNavCards } from '../TabNavCards.js';

const Icon = () => null;

// WCAG 3.2.3: mecanismo de navegação repetido mantém a mesma ordem relativa.
// Os primitivos fixam a ordem (consumidores não reordenam); este teste-guarda
// trava regressão se alguém embaralhar os controles/links.
describe('NavegacaoConsistente (WCAG 3.2.3)', () => {
  it('Pagination mantém a ordem dos controles: tamanho, salto, primeira, anterior, próxima, última', () => {
    render(
      <Pagination
        page={3}
        totalPages={10}
        onPageChange={() => {}}
        pageSize={20}
        onPageSizeChange={() => {}}
      />,
    );
    const nav = screen.getByRole('navigation', { name: 'Paginação' });
    const controls = Array.from(nav.querySelectorAll('select, input, button')).map((el) =>
      el.tagName === 'SELECT'
        ? 'tamanho'
        : el.tagName === 'INPUT'
          ? 'salto'
          : (el.getAttribute('aria-label') ?? el.textContent?.trim()),
    );
    expect(controls).toEqual([
      'tamanho',
      'salto',
      'Pular',
      'Primeira página',
      'Anterior',
      'Próxima',
      'Última página',
    ]);
  });

  it('FloatingNavbar repete os links na mesma sequência no desktop e no menu móvel', () => {
    render(<FloatingNavbar />);
    const desktop = screen.getByRole('navigation', { name: 'Principal' });
    const desktopLinks = within(desktop)
      .getAllByRole('link')
      .map((a) => `${a.textContent}:${a.getAttribute('href')}`);
    fireEvent.click(screen.getByRole('button', { name: 'Abrir menu' }));
    const mobile = screen.getByRole('navigation', { name: 'Principal (móvel)' });
    const mobileLinks = within(mobile)
      .getAllByRole('link')
      .map((a) => `${a.textContent}:${a.getAttribute('href')}`);
    expect(mobileLinks).toEqual(desktopLinks);
    expect(desktopLinks.length).toBeGreaterThan(0);
  });

  it('TabNavCards mantém a ordem dos itens recebidos', () => {
    render(
      <TabNavCards
        items={[
          { id: 'a', icon: Icon, title: 'Alfa' },
          { id: 'b', icon: Icon, title: 'Beta' },
          { id: 'c', icon: Icon, title: 'Gama' },
        ]}
        activeId="a"
        onSelect={() => {}}
      />,
    );
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Alfa', 'Beta', 'Gama']);
  });
});
