import { describe, it, expect, afterEach } from 'vitest';
import React from 'react';
import { render, screen, cleanup } from '@testing-library/react';
import { VirtualTable, type ColumnDef } from '@/components/ui/VirtualTable';

interface Row { id: string; nome: string }
const columns: ColumnDef<Row>[] = [
  { key: 'nome', header: 'Nome', render: (r) => r.nome },
];

afterEach(cleanup);

function renderTable(data: Row[], loading: boolean) {
  return render(
    <VirtualTable
      data={data}
      columns={columns}
      getRowKey={(r) => r.id}
      loading={loading}
      loadingLabel="Carregando empresas…"
      height={400}
      emptyState={<p>Vazio confirmado</p>}
    />,
  );
}

describe('VirtualTable — estados', () => {
  it('carga inicial sem linhas anuncia role=status/aria-busy', () => {
    renderTable([], true);
    const status = screen.getByRole('status');
    expect(status).toHaveAttribute('aria-busy', 'true');
    expect(status.textContent).toContain('Carregando empresas…');
  });

  it('vazio confirmado mostra o emptyState', () => {
    renderTable([], false);
    expect(screen.getByText('Vazio confirmado')).toBeTruthy();
  });
});
