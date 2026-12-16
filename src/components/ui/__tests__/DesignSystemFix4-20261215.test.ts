import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { Checklist } from '../Checklist.js';
import { useConfirmDialog } from '../ConfirmDialog.js';
import { Pagination } from '../Pagination.js';

afterEach(() => {
  cleanup();
});

describe('Pagination — anúncio e estado (FIX-DESIGN-SYSTEM-4-20261215)', () => {
  it('página atual é live region e loading marca aria-busy no nav', () => {
    const { rerender } = render(
      React.createElement(Pagination, { page: 2, totalPages: 5, onPageChange: () => {} }),
    );
    expect(screen.getByRole('status')).toHaveTextContent('Página 2 de 5');
    expect(screen.getByRole('navigation', { name: 'Paginação' })).not.toHaveAttribute('aria-busy');
    rerender(
      React.createElement(Pagination, {
        page: 3,
        totalPages: 5,
        onPageChange: () => {},
        loading: true,
      }),
    );
    expect(screen.getByRole('status')).toHaveTextContent('Página 3 de 5');
    expect(screen.getByRole('navigation', { name: 'Paginação' })).toHaveAttribute(
      'aria-busy',
      'true',
    );
  });
});

function ConfirmHarness({ onResult }: { onResult: (v: boolean) => void }) {
  const { confirm, dialog } = useConfirmDialog();
  return React.createElement(
    React.Fragment,
    null,
    React.createElement(
      'button',
      {
        type: 'button',
        onClick: () => {
          void confirm({
            title: 'Excluir registro?',
            description: 'Esta ação não pode ser desfeita.',
            variant: 'danger',
            confirmLabel: 'Excluir',
          }).then(onResult);
        },
      },
      'Abrir',
    ),
    React.createElement(
      'button',
      {
        type: 'button',
        onClick: () => {
          void confirm({ title: 'Segundo', description: 'Outro' }).then(onResult);
        },
      },
      'Abrir segundo',
    ),
    dialog,
  );
}

describe('ConfirmDialog — descrição associada e foco seguro', () => {
  it('diálogo danger é descrito pela descrição e foca o Cancelar', async () => {
    render(React.createElement(ConfirmHarness, { onResult: () => {} }));
    fireEvent.click(screen.getByRole('button', { name: 'Abrir' }));
    const dialog = await screen.findByRole('dialog', { name: 'Excluir registro?' });
    expect(dialog).toHaveAccessibleDescription('Esta ação não pode ser desfeita.');
    expect(screen.getByRole('button', { name: 'Cancelar' })).toHaveFocus();
  });

  it('segundo confirm resolve o anterior como cancelado, sem promessa pendurada', async () => {
    const results: boolean[] = [];
    render(React.createElement(ConfirmHarness, { onResult: (v: boolean) => results.push(v) }));
    fireEvent.click(screen.getByRole('button', { name: 'Abrir' }));
    await screen.findByRole('dialog', { name: 'Excluir registro?' });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Abrir segundo', hidden: true }));
    });
    expect(results).toEqual([false]);
    expect(await screen.findByRole('dialog', { name: 'Segundo' })).toBeInTheDocument();
  });
});

describe('Checklist — estado em texto', () => {
  it('item cumprido e pendente são anunciados, não só cor', () => {
    render(
      React.createElement(Checklist, {
        items: [
          { id: 'a', text: 'Configurar conta', checked: true },
          { id: 'b', text: 'Importar contatos' },
        ],
      }),
    );
    const items = screen.getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('Configurar conta (concluído)');
    expect(items[1]).toHaveTextContent('Importar contatos (pendente)');
  });
});
