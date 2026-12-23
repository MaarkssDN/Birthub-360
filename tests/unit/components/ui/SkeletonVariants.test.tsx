import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import {
  CardSkeleton,
  ChartSkeleton,
  ListSkeleton,
  MetricSkeleton,
  TableSkeleton,
} from '../../../../src/components/ui/Skeleton.js';

afterEach(() => {
  cleanup();
});

describe('variantes compostas de Skeleton (Célia 33)', () => {
  it('anuncia carregamento por padrão com label específico de cada variante', () => {
    render(
      <>
        <MetricSkeleton />
        <CardSkeleton />
        <TableSkeleton rows={1} cols={2} />
        <ListSkeleton items={1} />
        <ChartSkeleton />
      </>,
    );

    for (const label of [
      'Carregando métricas…',
      'Carregando conteúdo…',
      'Carregando tabela…',
      'Carregando lista…',
      'Carregando gráfico…',
    ]) {
      const status = screen.getByRole('status', { name: label });
      expect(status).toHaveAttribute('aria-live', 'polite');
      expect(status).toHaveAttribute('aria-busy', 'true');
    }
  });

  it('aceita label específico do conteúdo que está carregando', () => {
    render(<ListSkeleton items={2} label="Carregando histórico de ligações…" />);

    expect(
      screen.getByRole('status', { name: 'Carregando histórico de ligações…' }),
    ).toBeInTheDocument();
  });

  it('decorative não cria live region quando o pai já anuncia', () => {
    const { container } = render(
      <>
        <MetricSkeleton decorative />
        <CardSkeleton decorative />
        <TableSkeleton decorative rows={1} cols={1} />
        <ListSkeleton decorative items={1} />
        <ChartSkeleton decorative />
      </>,
    );

    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(container.querySelectorAll(':scope > [aria-hidden="true"]')).toHaveLength(5);
  });

  it('repassa shimmer aos átomos e aceita className em tabela/lista', () => {
    const { container } = render(
      <>
        <TableSkeleton className="tabela-custom" rows={1} cols={2} shimmer={false} />
        <ListSkeleton className="lista-custom" items={1} shimmer={false} />
      </>,
    );

    expect(screen.getByRole('status', { name: 'Carregando tabela…' })).toHaveClass(
      'tabela-custom',
    );
    expect(screen.getByRole('status', { name: 'Carregando lista…' })).toHaveClass('lista-custom');
    expect(container.querySelectorAll('.bh-skeleton-shimmer')).toHaveLength(0);
    expect(container.querySelectorAll('.animate-pulse').length).toBeGreaterThan(0);
  });
});
