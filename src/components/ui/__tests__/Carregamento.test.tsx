import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Pagination } from '../Pagination.js';
import { ListSkeleton, MetricSkeleton, Skeleton } from '../Skeleton.js';

describe('Carregamento', () => {
  it('Skeleton e compostos são decorativos (anúncio é do contêiner, sem repetir)', () => {
    const { container } = render(
      <div role="status" aria-busy="true" aria-label="Carregando Cockpit">
        <Skeleton className="h-4 w-20" />
        <MetricSkeleton />
        <MetricSkeleton />
        <ListSkeleton items={2} />
      </div>,
    );
    // Um único anúncio: o do contêiner. Nenhum skeleton vira live region.
    expect(screen.getAllByRole('status')).toHaveLength(1);
    for (const el of container.querySelectorAll('.aurora-skeleton')) {
      expect(el.getAttribute('aria-hidden')).toBe('true');
    }
  });

  it('Pagination anuncia carregamento uma vez via status persistente + aria-busy', () => {
    const { rerender } = render(
      <Pagination page={1} totalPages={3} onPageChange={() => {}} loading={false} />,
    );
    const nav = screen.getByRole('navigation', { name: 'Paginação' });
    const status = screen.getByRole('status');
    expect(nav.hasAttribute('aria-busy')).toBe(false);
    expect(status.textContent).toBe('');

    rerender(<Pagination page={1} totalPages={3} onPageChange={() => {}} loading />);
    expect(nav.getAttribute('aria-busy')).toBe('true');
    // Mesma região viva (não nasceu com o conteúdo): só o texto muda.
    expect(screen.getByRole('status')).toBe(status);
    expect(status.textContent).toBe('Carregando…');
  });
});
