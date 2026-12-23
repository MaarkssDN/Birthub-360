import { describe, it, expect, afterEach } from 'vitest';
import React from 'react';
import { render, screen, cleanup } from '@testing-library/react';
import { DataTable, type DataTableColumnDef } from '@/components/ui/DataTable';

interface Row { id: string; nome: string }
const columns: DataTableColumnDef<Row>[] = [
  { id: 'nome', header: 'Nome', accessorKey: 'nome' },
];
const rows: Row[] = [{ id: '1', nome: 'Ana' }];

afterEach(cleanup);

function renderTable(data: Row[], loading: boolean) {
  return render(
    <DataTable
      data={data}
      columns={columns}
      getRowId={(r) => r.id}
      sorting={[]}
      onSortingChange={() => {}}
      loading={loading}
      loadingLabel="Carregando contatos…"
      caption="Contatos"
      emptyState={<p>Vazio confirmado</p>}
    />,
  );
}

describe('DataTable — estados', () => {
  it('carga inicial sem linhas anuncia role=status/aria-busy', () => {
    renderTable([], true);
    const status = screen.getByRole('status');
    expect(status).toHaveAttribute('aria-busy', 'true');
    expect(status.textContent).toContain('Carregando contatos…');
  });

  it('refetch mantém as linhas exibidas (sem skeleton sobre dado válido)', () => {
    renderTable(rows, true);
    expect(screen.getByText('Ana')).toBeTruthy();
    expect(screen.getByRole('table')).toHaveAttribute('aria-busy', 'true');
  });

  it('vazio confirmado mostra o emptyState', () => {
    renderTable([], false);
    expect(screen.getByText('Vazio confirmado')).toBeTruthy();
  });
});
