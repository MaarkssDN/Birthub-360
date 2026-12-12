/**
 * DataTable — tabela headless sobre @tanstack/react-table (Blueprint 45, Onda 0B).
 *
 * Piloto: Contatos. Ordenação é sempre server-side (`manualSorting`): o estado
 * de sorting é controlado pela tela, que sincroniza com a query — este
 * componente nunca ordena só a página atual fingindo ordenação global.
 *
 * Acessibilidade (WCAG AA): tabela semântica real (table/thead/tbody/th
 * scope="col"), cabeçalho ordenável como <button> dentro do <th> com
 * aria-sort, ciclo asc → desc → sem ordenação, região rolável focável e
 * nomeada, anúncio discreto via aria-live e foco visível com token do tema.
 * Sem virtualização (decisão R1 caminho A, Agente 00): teto registrado de
 * DATA_TABLE_MAX_ROWS linhas por página — semântica completa vale mais que
 * virtualizar dataset pequeno, e o débito de cabeçalho não navegável do
 * VirtualTable não é herdado aqui. Página maior que o teto ou scroll infinito
 * exigem reintroduzir virtualização preservando a semântica (caminho B).
 */

import {
  type ColumnDef,
  flexRender,
  getCoreRowModel,
  type SortingState,
  useReactTable,
} from '@tanstack/react-table';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import type { CSSProperties, ReactNode } from 'react';

export type DataTableColumnDef<T> = ColumnDef<T, unknown>;

/** Teto registrado de linhas por página sem virtualização (R1 caminho A). */
export const DATA_TABLE_MAX_ROWS = 100;
export type DataTableSortingState = SortingState;

/** Metadados de apresentação por coluna (via `meta` do ColumnDef). */
export interface DataTableColumnMeta {
  /** Nome acessível da coluna (usado no botão de ordenação). */
  label?: string;
  /** Largura em pixels ou string CSS. */
  width?: number | string;
  align?: 'left' | 'center' | 'right';
  /** Classes extras no <th> e no <td> (ex.: ocultar a coluna inteira num breakpoint — cabeçalho ordenável oculto não pode ficar focável invisível). */
  className?: string;
}

interface DataTableProps<T> {
  data: T[];
  columns: DataTableColumnDef<T>[];
  getRowId: (row: T) => string;
  /** Estado de ordenação controlado pela tela (server-side). */
  sorting: DataTableSortingState;
  onSortingChange: (sorting: DataTableSortingState) => void;
  loading?: boolean;
  emptyState?: ReactNode;
  /** Nome acessível da tabela (caption). */
  caption: string;
  /** Anúncio discreto de ordenação/página para leitor de tela. */
  sortAnnouncement?: string;
  /** Classes extras por linha (ex.: indicação de linha selecionada). */
  rowClassName?: (row: T) => string;
  className?: string;
}

const SKELETON_ROWS = 8;

function alignClass(align: DataTableColumnMeta['align']): string {
  return align === 'center' ? 'text-center' : align === 'right' ? 'text-right' : 'text-left';
}

function widthStyle(width: DataTableColumnMeta['width']): CSSProperties | undefined {
  return width === undefined ? undefined : { width };
}

export function DataTable<T>({
  data,
  columns,
  getRowId,
  sorting,
  onSortingChange,
  loading = false,
  emptyState,
  caption,
  sortAnnouncement,
  rowClassName,
  className = '',
}: DataTableProps<T>) {
  const table = useReactTable({
    data,
    columns,
    getRowId: (row) => getRowId(row),
    state: { sorting },
    onSortingChange: (updater) => {
      onSortingChange(typeof updater === 'function' ? updater(sorting) : updater);
    },
    manualSorting: true,
    enableMultiSort: false,
    getCoreRowModel: getCoreRowModel(),
  });

  if (!loading && data.length === 0) {
    return (
      <div className={`flex h-full items-center justify-center ${className}`}>
        {emptyState ?? <p className="text-sm text-ink-2">Nenhum registro encontrado.</p>}
      </div>
    );
  }

  return (
    <div className={`flex h-full flex-col ${className}`}>
      <p className="sr-only" aria-live="polite">
        {sortAnnouncement ?? ''}
      </p>
      {/* biome-ignore lint/a11y/useSemanticElements: região rolável genérica — section criaria landmark indevido (mesmo padrão de Table.tsx). */}
      <div
        role="group"
        aria-label={`Área com rolagem da tabela ${caption}`}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: rolagem precisa ser focável por teclado (axe scrollable-region-focusable, WCAG 2.1.1).
        tabIndex={0}
        className="min-h-0 flex-1 overflow-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-inset"
      >
        <table className="w-full caption-bottom border-collapse text-sm" aria-busy={loading}>
          <caption className="sr-only">{caption}</caption>
          <thead className="sticky top-0 z-10 bg-surface/90 backdrop-blur-sm">
            {table.getHeaderGroups().map((headerGroup) => (
              <tr key={headerGroup.id} className="border-b border-line">
                {headerGroup.headers.map((header) => {
                  const meta = header.column.columnDef.meta as DataTableColumnMeta | undefined;
                  const canSort = header.column.getCanSort();
                  const sorted = header.column.getIsSorted();
                  const label =
                    meta?.label ??
                    (typeof header.column.columnDef.header === 'string'
                      ? header.column.columnDef.header
                      : header.column.id);
                  return (
                    <th
                      key={header.id}
                      scope="col"
                      aria-sort={
                        canSort
                          ? sorted === 'asc'
                            ? 'ascending'
                            : sorted === 'desc'
                              ? 'descending'
                              : 'none'
                          : undefined
                      }
                      style={widthStyle(meta?.width)}
                      className={`px-4 py-2.5 text-[10px] font-black uppercase tracking-widest text-ink-2 ${alignClass(meta?.align)} ${meta?.className ?? ''}`}
                    >
                      {header.isPlaceholder ? null : canSort ? (
                        <button
                          type="button"
                          onClick={header.column.getToggleSortingHandler()}
                          aria-label={`Ordenar por ${label}${
                            sorted === 'asc'
                              ? ', atualmente crescente'
                              : sorted === 'desc'
                                ? ', atualmente decrescente'
                                : ''
                          }`}
                          className={`inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-lg px-1 uppercase tracking-widest transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring ${
                            meta?.align === 'right' ? 'flex-row-reverse' : ''
                          }`}
                        >
                          {flexRender(header.column.columnDef.header, header.getContext())}
                          {sorted === 'asc' ? (
                            <ArrowUp className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          ) : sorted === 'desc' ? (
                            <ArrowDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          ) : (
                            <ArrowUpDown
                              className="h-3.5 w-3.5 shrink-0 opacity-60"
                              aria-hidden="true"
                            />
                          )}
                        </button>
                      ) : (
                        flexRender(header.column.columnDef.header, header.getContext())
                      )}
                    </th>
                  );
                })}
              </tr>
            ))}
          </thead>
          <tbody>
            {loading
              ? Array.from({ length: SKELETON_ROWS }, (_, rowIndex) => (
                  <tr key={rowIndex} className="h-[72px] animate-pulse border-b border-line">
                    {columns.map((_column, columnIndex) => (
                      <td key={columnIndex} className="px-4">
                        <div className="h-4 w-3/4 rounded-lg bg-surface-2" />
                      </td>
                    ))}
                  </tr>
                ))
              : table.getRowModel().rows.map((row) => (
                  <tr
                    key={row.id}
                    className={`group h-[72px] border-b border-line transition-colors hover:bg-surface-2 ${rowClassName ? rowClassName(row.original) : ''}`}
                  >
                    {row.getVisibleCells().map((cell) => {
                      const meta = cell.column.columnDef.meta as DataTableColumnMeta | undefined;
                      return (
                        <td
                          key={cell.id}
                          style={widthStyle(meta?.width)}
                          className={`px-4 align-middle text-sm text-ink ${alignClass(meta?.align)} ${meta?.className ?? ''}`}
                        >
                          {flexRender(cell.column.columnDef.cell, cell.getContext())}
                        </td>
                      );
                    })}
                  </tr>
                ))}
          </tbody>
        </table>
        {loading ? (
          <p className="sr-only" role="status">
            Carregando…
          </p>
        ) : null}
      </div>
    </div>
  );
}
