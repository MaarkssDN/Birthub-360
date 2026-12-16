import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import React, { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DATA_TABLE_MAX_ROWS,
  DataTable,
  type DataTableColumnDef,
  type DataTableSortingState,
} from '../DataTable.js';

afterEach(() => {
  cleanup();
});

interface Row {
  id: string;
  name: string;
  company: string;
}

const rows: Row[] = [
  { id: '2', name: 'Beatriz', company: 'Beta' },
  { id: '1', name: 'Ana', company: 'Alfa' },
];

const columns: DataTableColumnDef<Row>[] = [
  {
    id: 'name',
    accessorKey: 'name',
    header: 'Contato',
    enableSorting: true,
    meta: { label: 'Contato' },
    cell: ({ row }) => row.original.name,
  },
  {
    id: 'empresa',
    header: 'Empresa',
    enableSorting: false,
    meta: { label: 'Empresa' },
    cell: ({ row }) => row.original.company,
  },
];

function Harness({
  onSortingChange,
  sortAnnouncement,
}: {
  onSortingChange?: (sorting: DataTableSortingState) => void;
  sortAnnouncement?: string;
}) {
  const [sorting, setSorting] = useState<DataTableSortingState>([]);
  return React.createElement(DataTable<Row>, {
    data: rows,
    columns,
    getRowId: (row: Row) => row.id,
    sorting,
    onSortingChange: (next: DataTableSortingState) => {
      setSorting(next);
      onSortingChange?.(next);
    },
    caption: 'Contatos',
    sortAnnouncement,
  });
}

describe('DataTable (piloto TanStack Table — Onda 0B)', () => {
  it('renderiza tabela semântica com caption, scope e aria-sort inicial none', () => {
    render(React.createElement(Harness));
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(screen.getByText('Contatos', { selector: 'caption' })).toBeInTheDocument();
    const contato = screen.getByRole('columnheader', { name: /Contato/ });
    expect(contato).toHaveAttribute('scope', 'col');
    expect(contato).toHaveAttribute('aria-sort', 'none');
    // Coluna não ordenável: sem botão e sem aria-sort.
    const empresa = screen.getByRole('columnheader', { name: 'Empresa' });
    expect(empresa).not.toHaveAttribute('aria-sort');
    expect(screen.queryByRole('button', { name: /Ordenar por Empresa/ })).not.toBeInTheDocument();
  });

  it('ciclo de ordenação asc → desc → sem ordenação, sem reordenar no cliente (manualSorting)', () => {
    const onSortingChange = vi.fn();
    render(React.createElement(Harness, { onSortingChange }));
    const button = screen.getByRole('button', { name: 'Ordenar por Contato' });

    fireEvent.click(button);
    expect(onSortingChange).toHaveBeenLastCalledWith([{ id: 'name', desc: false }]);
    expect(screen.getByRole('columnheader', { name: /Contato/ })).toHaveAttribute(
      'aria-sort',
      'ascending',
    );
    expect(
      screen.getByRole('button', { name: 'Ordenar por Contato, atualmente crescente' }),
    ).toBeInTheDocument();

    fireEvent.click(button);
    expect(onSortingChange.mock.calls.at(-1)).toEqual([[{ id: 'name', desc: true }]]);
    expect(screen.getByRole('columnheader', { name: /Contato/ })).toHaveAttribute(
      'aria-sort',
      'descending',
    );

    fireEvent.click(button);
    expect(onSortingChange).toHaveBeenLastCalledWith([]);
    expect(screen.getByRole('columnheader', { name: /Contato/ })).toHaveAttribute(
      'aria-sort',
      'none',
    );

    // manualSorting: a ordem exibida é a que o servidor mandou (Beatriz antes de Ana),
    // mesmo com sorting desc — quem ordena é o backend, não a página atual.
    const cells = screen.getAllByRole('cell').map((cell) => cell.textContent);
    expect(cells).toEqual(['Beatriz', 'Beta', 'Ana', 'Alfa']);
  });

  it('cabeçalho ordenável é focável por teclado e anuncia a ordenação via aria-live', () => {
    render(
      React.createElement(Harness, {
        sortAnnouncement: 'Ordenado por contato, crescente. Página 1 de 3.',
      }),
    );
    const button = screen.getByRole('button', { name: 'Ordenar por Contato' });
    button.focus();
    expect(button).toHaveFocus();
    expect(screen.getByText('Ordenado por contato, crescente. Página 1 de 3.')).toHaveAttribute(
      'aria-live',
      'polite',
    );
    // Região rolável nomeada e focável (axe scrollable-region-focusable).
    const region = screen.getByRole('group', { name: 'Área com rolagem da tabela Contatos' });
    expect(region).toHaveAttribute('tabindex', '0');
  });

  it('estado vazio mostra o emptyState sem tabela', () => {
    render(
      React.createElement(DataTable<Row>, {
        data: [],
        columns,
        getRowId: (row: Row) => row.id,
        sorting: [],
        onSortingChange: () => {},
        caption: 'Contatos',
        emptyState: React.createElement('p', null, 'Nenhum contato encontrado'),
      }),
    );
    expect(screen.getByText('Nenhum contato encontrado')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('loading marca aria-busy e anuncia carregamento', () => {
    render(
      React.createElement(DataTable<Row>, {
        data: [],
        columns,
        getRowId: (row: Row) => row.id,
        sorting: [],
        onSortingChange: () => {},
        caption: 'Contatos',
        loading: true,
      }),
    );
    expect(screen.getByRole('table')).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByRole('status')).toHaveTextContent('Carregando');
  });

  it('sem meta.label usa header string ou id da coluna e aplica alinhamento/largura', () => {
    const fallbackColumns: DataTableColumnDef<Row>[] = [
      {
        id: 'name',
        accessorKey: 'name',
        header: 'Nome',
        meta: { align: 'center', width: 120 },
      },
      {
        id: 'score',
        accessorFn: (row) => row.name.length,
        header: () => 'Pontos',
        meta: { align: 'right', width: '8rem' },
      },
      {
        id: 'extra',
        accessorFn: (row) => row.company,
        header: () => 'Extra',
      },
    ];
    render(
      React.createElement(DataTable<Row>, {
        data: rows,
        columns: fallbackColumns,
        getRowId: (row: Row) => row.id,
        sorting: [],
        onSortingChange: () => {},
        caption: 'Contatos',
      }),
    );

    // Sem meta.label: header string vira o nome acessível; header função cai no id.
    expect(screen.getByRole('button', { name: 'Ordenar por Nome' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ordenar por score' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ordenar por extra' })).toBeInTheDocument();
    const nomeHeader = screen.getByRole('columnheader', { name: /Nome/ });
    expect(nomeHeader).toHaveClass('text-center');
    expect(nomeHeader).toHaveStyle({ width: '120px' });
    const scoreHeader = screen.getByRole('columnheader', { name: /Pontos/ });
    expect(scoreHeader).toHaveClass('text-right');
    expect(scoreHeader).toHaveStyle({ width: '8rem' });
    // Coluna alinhada à direita inverte o botão para o ícone ficar junto à borda.
    expect(screen.getByRole('button', { name: 'Ordenar por score' })).toHaveClass(
      'flex-row-reverse',
    );
  });

  it('sem dados e sem emptyState mostra a mensagem padrão, sem tabela', () => {
    render(
      React.createElement(DataTable<Row>, {
        data: [],
        columns,
        getRowId: (row: Row) => row.id,
        sorting: [],
        onSortingChange: () => {},
        caption: 'Contatos',
      }),
    );

    expect(screen.getByText('Nenhum registro encontrado.')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('teto registrado sem virtualização é 100 linhas/página (R1 caminho A)', () => {
    expect(DATA_TABLE_MAX_ROWS).toBe(100);
  });

  it('meta.className oculta a coluna inteira (th+td) e rowClassName marca a linha', () => {
    const cols: DataTableColumnDef<Row>[] = [
      {
        id: 'name',
        header: 'Contato',
        meta: { label: 'Contato' },
        cell: ({ row }) => row.original.name,
      },
      {
        id: 'company',
        header: 'Empresa',
        meta: { label: 'Empresa', className: 'hidden md:table-cell' },
        cell: ({ row }) => row.original.company,
      },
    ];
    render(
      React.createElement(DataTable<Row>, {
        data: rows,
        columns: cols,
        getRowId: (row: Row) => row.id,
        sorting: [],
        onSortingChange: () => {},
        caption: 'Empresas',
        rowClassName: (row: Row) => (row.id === '1' ? 'bg-brand/5' : ''),
      }),
    );

    expect(screen.getByRole('columnheader', { name: /Empresa/ })).toHaveClass(
      'hidden',
      'md:table-cell',
    );
    expect(screen.getByText('Alfa').closest('td')).toHaveClass('hidden', 'md:table-cell');
    expect(screen.getByText('Ana').closest('tr')).toHaveClass('bg-brand/5');
    expect(screen.getByText('Beatriz').closest('tr')).not.toHaveClass('bg-brand/5');
  });
});
