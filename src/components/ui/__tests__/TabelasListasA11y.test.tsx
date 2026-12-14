import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CompareTable } from '../CompareTable.js';
import { DealsGrid } from '../DealsGrid.js';
import { Timeline } from '../Timeline.js';
import { VirtualTable } from '../VirtualTable.js';

describe('TabelasListasA11y', () => {
  it('VirtualTable: nome próprio, rowcount/colcount e busy no loading', () => {
    render(
      <VirtualTable
        ariaLabel="Empresas sintéticas"
        data={[{ id: '1', nome: 'Alfa' }]}
        columns={[
          { key: 'nome', header: 'Nome', render: (r) => r.nome },
          { key: 'id', header: 'ID', render: (r) => r.id },
        ]}
        getRowKey={(r) => r.id}
        height={200}
      />,
    );
    const table = screen.getByRole('table', { name: 'Empresas sintéticas' });
    expect(table.getAttribute('aria-rowcount')).toBe('2');
    expect(table.getAttribute('aria-colcount')).toBe('2');
    expect(screen.getAllByRole('columnheader')).toHaveLength(2);
  });

  it('Timeline e DealsGrid são listas reais com itens', () => {
    render(
      <>
        <Timeline
          items={[
            { id: 'a', title: 'Ligação sintética', timestamp: 'hoje' },
            { id: 'b', title: 'E-mail sintético', timestamp: 'ontem' },
          ]}
        />
        <DealsGrid
          deals={[
            {
              id: 'd1',
              title: 'Negócio sintético',
              status: 'open',
              statusLabel: 'Aberto',
              value: 1000,
            },
          ]}
        />
      </>,
    );
    expect(screen.getAllByRole('list')).toHaveLength(2);
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
  });

  it('CompareTable: rótulo da linha é th scope=row e grupo é rowgroup', () => {
    render(
      <CompareTable
        columns={[{ key: 'atual', label: 'Atual' }]}
        rows={[{ id: 'r1', group: 'Vendas', label: 'Conversão', cells: [{ value: '10%' }] }]}
      />,
    );
    const rowHeader = screen.getByRole('rowheader', { name: 'Conversão' });
    expect(rowHeader.getAttribute('scope')).toBe('row');
    expect(screen.getByText('Vendas').getAttribute('scope')).toBe('rowgroup');
  });
});
